# WS9: the test matrix with the legacy booking door closed (9 Dec)

**Question.** After the reviewed switch (`legacy_booking = refused`), and later 0136, `hold_slot` and `book_at_desk`
answer `update_required`. Do the suites still prove what they proved, or did they only pass because they booked
through the door?

**Answer.** Yes, after migrating them to the accepted-price path. The full local matrix now runs with the door
closed (`LEGACY_CLOSED=1`), and with it open (the default). Results are in the campaign report.

## What was done

**68 files** referenced the doors. Each was classified:

| Class | Files | Treatment |
|---|---|---|
| A. Tests **of** the doors | `legacy/enforce.sh`, `m86/old_app_answers.sh`, run.sh's own grant and door checks | Keep the doors. `enforce.sh` and `old_app_answers.sh` now open the door in their own copy first, which is 0133's state as applied. Every transition is the suite's own |
| B. Self-built older bases (migrations up to 0093 or 0123) | `blocks.sh`, `confirmations/c0123*.sh`, `grace.sh`, `price/price_undo.sh`, `pilot/rollback_0093.sh`, `fixes/*`, `integration/m1_0123*`, `staff_moves/tests.sql`, `audit/run_audit.sh` | Keep the doors. Those bases predate `reserve_quoted`, so the door is the only path, as on the dates they test |
| C. Remote staging and live scripts | `staging_*`, `.github/tests/staging-pilot0093-steps.sh` | Untouched. A test shim is never installed there; they move to `reserve_quoted` when staging closes the door |
| D. "A player reserves a slot" as setup or as the subject (50 files: SQL, shell and Node, PostgREST included) | everything else | Book through `t_hold_slot` / `t_book_at_desk` |
| E. Website unit test asserting that **no** door is called | `PlayerGrid.details.test.tsx` | Untouched (it is right as it is) |

**The shims** (`supabase/tests/fixtures/legacy_shims.sql`; test-only, never a migration):
- They have the doors' signatures, answers and refusals, and are security definer like the doors.
- The refusals the cores raise before reserving are checked in the cores' own order.
- Then **one** `reserve_quoted` call with the authoritative quote runs the same reviewed cores.
- run.sh installs them into `courtbook_test`.
- The five full self-built bases install them as well (`m12_m1_m3`, `platform_fault_owed`, `adversarial_m12`, `payment_gaps_m12`, `role_matrix_m12`).
- `run_all_local.sh` restores them before each suite when a suite rebuilt the base from an older revision (staff_moves, candidate).

**Fixed along the way:**
- **Stale controls (pre-existing).**
  - `deletion_lock_order.sh` CONTROL and `idempotency_limits.sh` CONTROL patched the public doors. Since 0133 the reviewed bodies are the cores, so the controls could no longer find the line they remove.
  - `idempotency_limits.sh` also still looked for `for update` after the 9 Dec `for no key update`.
  - Both now target the cores.
- **`court_price_never_online.sh` control.** `0110_down` and `0110` redefine the public `hold_slot` with their own full body, so the control calls that function directly. N1–N3 use the accepted-price path.
- **`fee_online` M3b.** The "no real club on fee_online while the door is open" check now opens the door for itself.
- **Synthetic data generator.** It now books through `booking_quote` → `reserve_quoted`; it silently produced no paid holds with the door closed.
- **`authz_fuzz`** and the **M1 sweep** skip `t_*` test shims; they are not product functions.

## A deadlock the first shim caused, and what it shows

The first version of the shim did two passes inside one transaction:
1. It sent a placeholder quote.
2. On `price_changed` it sent the returned quote.

`stress_m12` X1 (20 players on one slot) then got `40P01`:
- Process A rolled back the subtransaction in which it had locked the court.
- A waiter checked A's subtransaction in the window before its abort was visible, so it waited on A's parent transaction.
- A, now in its second pass, queued for the same court row behind that waiter.

`reserve_quoted` itself never does this. After it rolls its subtransaction back, it only reads (`booking_quote`) and returns. A client that gets `price_changed` retries in a **new** transaction.

So clients and the website are not exposed. The shim now makes one pass, and X1 passes (`stress_m12` 48/48).

**Rule added to `LOCK-ORDER-9DEC.md`:** never take row locks again after rolling back a subtransaction that held them,
in the same transaction.

## Running it

```bash
LEGACY_CLOSED=1 LOCAL_PGPASSWORD=localtest bash supabase/tests/run_all_local.sh /tmp/matrix-closed
```

`run.sh` closes the door in `courtbook_test` after its own checks. Every suite built on that base then runs with the door closed.
