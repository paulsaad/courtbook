# Seeded booking-safety stress (Main, 9 Dec; WS6)

Harness: `supabase/tests/stress/booking_stress.mjs` and `booking_stress.sh`. It is local only and runs on a scratch
copy of the test database, with the legacy doors closed, one `fee_online` club and one at-desk club.

**How a run works:**
- A seeded generator fixes **which** operations run, and with which arguments.
- `WORKERS` committed sessions run them concurrently, so the interleaving is the database's and differs between runs.
- Afterwards the database is checked independently of the functions that wrote it.

**Operations, by weight:**

| Operation | Weight |
|---|---|
| reserve | 30 |
| simultaneous competing reservation | 8 |
| staff walk-in (`staff_book_req`) | 7 |
| court block | 3 |
| staff move | 6 |
| player cancel or release | 7 |
| staff cancel | 4 |
| hold expiry (time passes, then the court is touched) | 4 |
| payment success | 10 |
| unknown or failed outcome | 3 |
| late callback | 3 |
| price change | 3 |
| club closure | 1 |
| court deactivation or activation | 2 |
| reused token with another slot | 4 |
| dropped connection mid-reservation | 2 |
| lost answer, retried with the same token | 4 |

Slots fall in the next 2–6 days, 08:00–21:30 Beirut, lasting 60, 90 or 120 minutes, on 9 courts, with 40 players and
4 staff.

**What is checked after every run:**
- No overlap of live bookings on a court.
- No live booking under a block.
- Money and booking states agree.
- Every successful attempt has exactly one charge, and there are never two unresolved attempts on one payment.
- A payment is paid exactly when it has one kept charge, and every confirmed fee booking has its kept charge.
- No provider refund is counted twice.
- Rule P history is respected.
- One booking per owner and token.
- No live future booking on an inactive court.
- Nothing remains from a dropped connection.
- The finance check (`supabase/tools/finance_check.sql`) reports no error.
- Every retried request whose first answer made a booking got that same booking.
- No reused token made a second booking.
- **No unexpected SQLSTATE.** Business refusals (P0001) and the overlap constraint (23P01) are expected; anything
  else fails the run.

**Environment:**
- PostgreSQL 16.15 and Node 22.23.4;
- the container has 2 CPUs and 7 GB of RAM;
- 8 workers, or 16 at 50,000 operations.

These are synthetic stress conditions, not a forecast of pilot traffic.

## Defects found by the stress (all fixed, each with a deterministic reproduction and a control)

| Run that found it | Defect | Fix | Reproduction / control |
|---|---|---|---|
| seed 7, 1,000 | `close_club` locked its courts in scan order → 40P01 with a move and a reservation | 0134: `lock_courts` first | stress; sequence 0134 R2 |
| seed 42, 1,000 | an attempt stamped with its transaction's start, earlier than the resolution it waited for → the history showed two unresolved attempts | 0132: `created_at = clock_timestamp()` | `lock_audit` L09b, CONTROL=nowstamp |
| seed 2026, 50,000 | `expire_stale_holds` locked holds before the court and was callable by clients → 40P01 | 0134: court first, ordered, EXECUTE revoked | stress; 0134 postcheck |
| seed 2026, 50,000 | the player row taken `FOR UPDATE` blocked foreign-key checks (`FOR KEY SHARE`) from court-first paths → hundreds of 40P01 | 0132/0133: `FOR NO KEY UPDATE` | stress; `closed_account_booking` still 22/0 |
| seed 42, 10,000 | a late success after a failure overwrote the first resolution time | 0132: `coalesce(provider_final_at, now())` | `lock_audit` L09c, CONTROL=refinal |

## Results on the final code (`int/080-9dec`, after all fixes)

| Seed | Operations | Workers | Calls | Done | Refused by name | Nothing to act on | Unexpected | Retries | Dropped connections | Reused tokens | Bookings | Elapsed |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1001 | 1,000 | 8 | 1,226 | 771 | 412 | 43 | 0 | 41 | 17 | 34 | 312 | 3.6 s |
| 42 | 1,000 | 8 | 1,225 | 747 | 436 | 42 | 0 | 33 | 20 | 51 | 298 | 3.7 s |
| 7 | 1,000 | 8 | 1,194 | 745 | 406 | 43 | 0 | 36 | 21 | 37 | 298 | 3.4 s |
| 1001 | 10,000 | 8 | 11,897 | 4,989 | 6,324 | 584 | 0 | 403 | 208 | 382 | 1,433 | 29.4 s |
| 42 | 10,000 | 8 | 11,838 | 4,826 | 6,336 | 676 | 0 | 387 | 208 | 403 | 1,396 | 29.1 s |
| 7 | 10,000 | 8 | 11,901 | 5,128 | 6,218 | 555 | 0 | 430 | 208 | 390 | 1,524 | 31.7 s |
| 2026 | 50,000 | 16 | 57,915 | 17,535 | 35,339 | 5,041 | 0 | 2,014 | 1,025 | 1,946 | 4,654 | 138.6 s |

Every run passed every check above.

**Control:** `CONTROL=nooverlap` drops the court overlap constraint and makes the block trigger accept everything. It
fails seed 7 at 1,000 operations (overlaps and blocks violated), so the invariants are not vacuous.

**Reading the columns:**
- **"Calls"** is larger than "operations": a competing reservation, a payment, or a retried request each make two
  calls.
- **"Nothing to act on"** means the operation found no booking or payment in the state it needed at that moment (for
  example, nothing pending to pay). These are counted, not hidden.

**Replay a run:**

    SEEDS=<seed> OPS=<n> WORKERS=<n> KEEP=1 bash supabase/tests/stress/booking_stress.sh

`KEEP=1` keeps `courtbook_stress` for inspection. The interleaving is not reproduced; a defect found once is therefore
turned into a deterministic test in `locks/lock_audit.mjs` (L09b, L09c) before it counts as fixed.
