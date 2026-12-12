# Extended adversarial qualification (WS7, 13 Dec)

All runs are local, on the integration tree `prep/090-readiness-int`: #441 `6c1b7da5` + this campaign + int `e7209cba`.
The drafts there are byte for byte the reviewed ones. Nothing ran on staging.

## 1. Results by threat

| Threat | Suites (checks) | Result |
|---|---|---|
| **Booking concurrency** | `contention.sh` (91); `matrix_races.sh` (21); `stress.sh` (25); `sustained.sh` (10 invariants over a simulated session, 0 unexpected errors); staging smoke concurrency and replay sections at every promotion stage (62) | all pass |
| **Authorization races** (role removed or demoted while a write is in flight; both orders; reception races) | `perm_races.sh` (20); `setup_races.sh` (12); `hours_races.sh` (13); `reception.sh` (16); `decisions.sh` (30, incl. D1r owner closure vs collection vs revocation) | all pass |
| **Financial replay and duplicates** (same request id, the lost answer, a double void, a payment racing a close) | `payment_idem.sh` (14); `money_races.sh` (45); `conservation.sh` (money conserved); `reconcile.sh` (10, independent reconciliation); `money_window_time.sh` (60 exact instants) | all pass |
| **Session revocation during operations** | `session_revocation.sh` (new, 7). See §2. | pass (V1 documents the token limit) |
| **Cross-club data isolation** | `access_matrix.sh` (590 calls × callers); `db_enforcement.sh` (127 functions × anon, a player and another club's staff; 18 tables); `privacy.sh`; `privacy_races.sh` (19); `route_matrix.sh` (441 page answers, I3 and I5) | all pass |
| **Customer search under concurrent load** | `supabase/tests/perf/customers_load.sh` (new). See §3. | pilot size: pass; scaled data on 2 cores: latency above budget (F-P1) |
| **Hostile input** | `adversarial_inputs.sh` (30) | pass |
| **Deliberate-breakage controls** | `controls/run.sh` (every planted defect must be proven applied and caught) | **59 of 59 caught** |

**Full club090 matrix on the integration head `e3f4a28d`: 53 of 53 suites pass.**
- Core `run.sh` with the 14 drafts in the reviewed order: 407/0.
- Helper grants 4/4, strict 5/5, inventory PASS.

## 2. Session revocation (new: `supabase/tests/club090/session_revocation.sh`, 7 of 7)

| # | Case | Result |
|---|---|---|
| V0 | a receptionist books at the desk | booked |
| V1 | their auth session and refresh tokens deleted (sign out everywhere): the same token books again | **still allowed until the token expires**. The database authorizes from the token and the current membership; it does not look sessions up (except for push, W4) |
| V2a/b | membership removed: the next desk write and the customer list | refused at once |
| V3 | the owner removes them while their desk write is running | the removal **waits** for the running write (1.7 s here); the write is kept; the removal completes after it |
| V3b | their next write | refused |
| V4 | a player's account is closing: a booking with a still-valid token | refused at once (`account_closed`) |

**F-S1 (design limit, documented).** "Signing someone out" does not stop calls made with a token already issued (Supabase
default expiry: 1 hour). What does stop them at once: removing the membership (staff) or closing the account (players).
- The pilot runbook says so: a staff departure is a removal.
- The device-fixture retirement already waits 65 minutes for this reason.
- Shortening the project's JWT expiry is a possible live setting (Paul), not a code change.

## 3. Customer search under concurrent load (F-P1)

Readers (reception and the manager, through RLS and the functions' own checks) loop over the four search shapes while
writers book and cancel walk-ins at the desk. Machine: 2 cores.

**Pilot-size data** (club090, about 2,000–6,500 bookings):

| Readers + writers | full p95 | phone p95 | name p95 | prefix p95 | desk write p95 | errors |
|---|---|---|---|---|---|---|
| 2 + 2 | 39 ms | 34 ms | 68 ms | 13 ms | 18 ms | 0 |
| 8 + 2 | 125 ms | 114 ms | 236 ms | 47 ms | 47 ms | 0 |

**Scaled data** (perf_scale: 85,361 bookings, 11,881 distinct phones; 30 s per row):

| Readers + writers | full p95 | phone p95 | name p95 | prefix p95 | desk write p95 | errors |
|---|---|---|---|---|---|---|
| 1 + 0 | 248 ms | 208 ms | 331 ms | 70 ms | — | 0 |
| 1 + 2 | 312 ms | 295 ms | 430 ms | 97 ms | 28 ms | 0 |
| 2 + 2 | 396 ms (620 ms over 60 s) | 344 ms | 530 ms (723 ms over 60 s) | 134 ms | 61 ms | 0 |
| 4 + 2 | 780 ms | 721 ms | 1,015 ms | 238 ms | 106 ms | 0 |
| 8 + 2 | 1,382 ms | 1,228 ms | 1,788 ms | 431 ms | 172 ms | 0 |

**Reading:**
- No errors, deadlocks or timeouts at any level.
- The desk writes stay fast.
- Each search costs about 200–300 ms of CPU at the scaled size. With more concurrent searches than cores, latency grows in proportion: throughput is flat, so this is queueing, not contention.
- The budget I set (2× the 300 ms single-session budget = 600 ms p95) holds at pilot size even at 8 readers. At the scaled size it fails from 2 readers + 2 writers on 2 cores.

Per Paul's instruction, **no schema change was made for margin**. The perf_scale plans show index use; nothing sequential in an interactive read.
- **Watch on live:** search p95 per club.
- **Revisit when** a club approaches tens of thousands of bookings, or several desks search at once.

## 4. Test defects found and fixed in this campaign

- **I3 (promotion rehearsal):** the drift control planted a function without a client grant, so 0149 rightly accepted it. It now grants it to a client role, and 0149 refuses and names it.
- **V3b (restore rehearsal):** the effective-privilege query errored on both databases, so two empty strings compared equal. Fixed (a `"char"` argument), and every check now refuses an empty expected value. The grant control is caught.
- **Route matrix:** a page that has started streaming answers 200 for a redirect or a "not found". The first version counted those as open pages. It now reads the refresh meta element and the RSC markers.
