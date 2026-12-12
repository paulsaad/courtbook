# S1 (close the legacy booking doors): local security rehearsal, 11 Dec

`supabase/tests/legacy/s1_rehearsal.sh`, local only, on a staging-like copy of `courtbook_test` built from int
`27951a13` (migrations 0001–0135 + seed). It complements `legacy/enforce.sh` (L1–L17, the per-role behaviour of the doors and
their rollbacks); it does not replace it.

**What is new here:**
- **S1 through the exact reviewed files and runner.** The `legacy_switch_close` step runs its preflight, statement and postcheck through `.github/scripts/run-check.sh`, in a read-only session.
- **A writer inventory.** Every function that can put a booking on a court: one that inserts, moves or confirms a booking, found transitively through what it calls.
- **The invariant**, checked before and after S1: the only client-executable writers are the two doors, which now refuse, and the reviewed paths.
- **Near-miss values** of the setting are checked.
- **Existing bookings, matchmaking and the staff calendar** are checked after S1.

## Staging-like copy
The copy is set up to look like staging:
- the staging marker lists every migration in the folder;
- the test-only `t_*` shims are removed (X0);
- the doors are open;
- the demo club books at the desk.

Existing bookings are made before S1: one through the open door (`book_at_desk`, the 0.7.x path) and one through `reserve_quoted` (the 0.8.0 path).

## Booking writers (before = after, W5)
`a/u/s` = executable by anon / authenticated / service_role. All `definer` writers have `search_path=public` (W3).

| Function | Mode | a/u/s | Reads the door | Class |
|---|---|---|---|---|
| `hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)` | definer | 011 | yes | **door** (0.7.x player hold) |
| `book_at_desk(uuid,timestamptz,timestamptz,uuid)` | definer | 011 | yes | **door** (0.7.x player desk booking) |
| `reserve_quoted(uuid,timestamptz,timestamptz,uuid,jsonb)` | definer | 011 | no | reviewed path (0.8.0, accepted price) |
| `staff_book(…6)` / `staff_book_req(…7)` | definer | 011 | no | reviewed path (staff walk-ins; refused to non-staff) |
| `move_booking_priced(…8)` | definer | 011 | no | reviewed path (staff moves; staff gate) |
| `hold_slot_core`, `book_at_desk_core` | definer | **000** | no | cores (W2: no client role) |
| `confirm_payment`, `record_attempt_result`, `reconcile_provider_charge` | definer | 001 | no | server key only (payment provider paths; payments off) |
| `expire_stale_holds(uuid)` | invoker | 000 | no | internal |
| `reject_block_over_booking()`, `reject_booking_over_block()` | definer | trigger | — | triggers (not callable) |

## Behaviour per role, before → after S1 (every probe rolled back)

| Path | Visitor | Player | Club staff | Staff, other club | App admin | Server key |
|---|---|---|---|---|---|---|
| `hold_slot` | permission denied → same | wrong_payment_mode → **update_required** | wrong_payment_mode → **update_required** | wrong_payment_mode → **update_required** | wrong_payment_mode → **update_required** | not_authenticated → **update_required** |
| `book_at_desk` | permission denied → same | booked → **update_required** | booked → **update_required** | booked → **update_required** | booked → **update_required** | not_authenticated → **update_required** |
| `reserve_quoted` | permission denied → same | booked → booked | booked → booked | booked → booked | booked → booked | not_authenticated → same |
| `staff_book_req` | permission denied → same | forbidden → forbidden | booked → booked | forbidden → forbidden | booked → booked | not_authenticated → same |
| `hold_slot_core`, `book_at_desk_core` | permission denied → same | permission denied → same | permission denied → same | permission denied → same | permission denied → same | permission denied → same |

The demo club books at the desk, as on staging. So `hold_slot`, the online-fee hold, refuses with `wrong_payment_mode` while the doors are open and with `update_required` once they are closed: the door check comes first. The open-door booking behaviour of `hold_slot` at an online-fee club is covered by `enforce.sh` L1. The server key reaching the door check first is also why it changes from `not_authenticated` to `update_required`.

Checks:
- **B1:** after S1, every role that can call the doors gets `update_required`.
- **B2:** visitors still cannot call the doors at all.
- **B3:** every other path gives each role exactly the same answer as before S1.
- **B4–B6:** the targeted after-S1 checks (`reserve_quoted` books for a player, staff walk-ins, cores out of reach).

## S1 itself (exact files)
- **S1a:** the preflight passes, read-only.
- **S1b:** the statement leaves exactly one closed setting.
- **S1c:** the postcheck passes, read-only.
- **S1d:** every booking row is identical before and after: S1 changes nothing but the setting.
- **S1e/S1f:** a second S1 stops at the preflight, and the statement alone updates 0 rows.
- **X3:** no near-miss value opens the doors: trailing or leading space, capitals, `open`, `true`, empty, a newline, or a missing row.

## After S1
- **E1–E3:** the booking made through the open door, and the accepted-price booking, are both readable and cancellable by their players.
- **E4:** the club's staff sees both on the desk.
- **M1:** a game linked to the pre-S1 booking can be posted. **M2:** another player joins it.
- **M3:** staff calendar walk-in. **M4:** the same court and time cannot be taken twice (constraint, not the UI).

## Negative controls (each must FAIL the run)

| Control | Defect planted in the copy | Caught by |
|---|---|---|
| `backdoor` | a new client-executable function calling `hold_slot_core` | W1 (before and after) |
| `coregrant` | EXECUTE on `hold_slot_core` granted to authenticated | W1, W2, B6 |
| `nodoorchk` | `hold_slot` without its door check | W4, B1 |
| `loosevalue` | the door reader trims and lowercases the value | X3 |

Result: clean run PASS (all checks); each control FAIL at the listed checks.

## Limits
- **Old clients.** They are represented by the exact RPCs 0.7.x calls (`hold_slot` and `book_at_desk` with its arguments). Behaviour through PostgREST and the 0.7.x app itself is covered by `m86/old_app_answers.sh` and Aux's device sessions, not here.
- **What the inventory finds.** It finds writers by their SQL text (insert, update of court/time, confirm) and through their callers. Dynamic SQL (`EXECUTE format(...)`) writing bookings would not be found; none exists today (checked by grep: no `execute` statement in a function that names `bookings` in a write).
