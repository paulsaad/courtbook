# Desk walk-in request IDs: reproductions, comparison and proposal (§6, 7 Dec)

**Prototype only.** `proto.sql` is applied by `test.sh` to a disposable local copy of `courtbook_test`. It is not in
`supabase/migrations`, the candidate or any release. A migration follows only after independent review and Paul's
approval.

## Reproductions (`test.sh`, deterministic, local PostgreSQL 16)
| # | Scenario | Current: `desk_walk_in_landed(court, start, end, name)` | Request ID prototype |
|---|---|---|---|
| 1 | two receptionists submit identical details | the one whose request failed is told **landed** (it is the other's booking) | that request created nothing: said truthfully |
| 2 | a successful booking's answer is lost | landed (right) | the retry returns **the same booking** (`replayed`) |
| 3 | R1's attempt never landed; R2 books identical meanwhile | R1 is told **landed** (wrong) | R1's request: no booking (right) |
| 4 | R1's booking is cancelled and replaced by an identical walk-in | **landed** (wrong: it is the replacement) | the retry returns R1's own booking, status `cancelled` |
| 5 | double click | one booking; the second click shows **`slot_taken`** | one booking; both clicks get it |
| 6 | network retry after success | the retry shows **`slot_taken`** | the same booking, `replayed` |
| 7 | the booking is moved, then R1 recovers | heuristic says **not landed**, R1 re-books: **two bookings for one customer** | the retry returns the moved booking; one booking |

Scenario 7 is a real defect: a double booking of one customer, occupying two slots. 1, 3 and 4 misattribute. 5 and 6
are confusing errors after a success.

## Options compared
| Option | Fixes | Limits |
|---|---|---|
| A. current heuristic | 2 | wrong in 1, 3, 4; duplicate in 7; errors in 5, 6 |
| B. heuristic + `created_by = me` | 1, 3 | still wrong in 4 (if R1 made the replacement) and 7; no idempotent retry |
| C. `bookings.client_token` with a unique index `(club_id, client_token) where source = 'staff'` | 2, 5, 6, partly 1/3 | the payload check would compare against the booking's **current** court and time, so a retry after a move (7) or the booking changing could not tell "same request" from "different request". The token is also lost if a booking row is ever re-created |
| **D. request ledger `staff_book_requests` (prototype)** | **all seven** | one small table and one new function; old builds unaffected |

The existing player idempotency (`client_token`, unique per player, 0051/0065) has the same idea but is keyed by the
player, and walk-ins have none, so it cannot be reused as is.

## Proposal (D), exactly as prototyped
- **Table** `staff_book_requests(club_id, request_id, created_by, payload, booking_id, created_at)`.
  - Primary key `(club_id, request_id)`. RLS on, no grants. Written only by the function, in the booking's own transaction.
  - `payload` is an md5 of `court|start|end|name|phone`, normalized. It is what was **asked**, kept even if the booking later moves or is cancelled.
- **Scope:** club and account.
  - The key is per club.
  - A replay must come from the same account with the same payload. Otherwise it is refused with `request_conflict`.
  - It never returns someone else's booking and never creates a second one.
- **Duplicate requests:**
  - an advisory lock on `(club, request)` serializes a double click and a retry racing the first;
  - the second call waits, then returns the first call's booking with `replayed = true`.
- **Lifetime:** 7 days. A retry only matters for minutes; 7 days keeps the desk's record for questions. Pruned by the existing 15-minute worker (`prune_staff_book_requests`).
- **Lost answer:** the desk simply retries with the same ID.
  - It gets the booking, its current status (`confirmed` or `cancelled`) and `replayed`.
  - The page can then say "Already booked" or "This booking was cancelled since".
  - `desk_request_outcome` is display-only and serves the asker only.
- **Staff changes:**
  - authorization is re-checked on every attempt, replays included;
  - removed staff are refused (`forbidden`).
- **Compatibility:**
  - the new call `staff_book_req(…, p_request)` delegates to the unchanged `staff_book` (same rules, locks and refusals);
  - `staff_book` stays for builds that do not send an ID, and the heuristic stays for them until they are gone;
  - existing bookings are untouched.
- **Audit:** every desk booking made through the new call records who asked, what was asked and when.
- **Website change (later, with the migration):** the walk-in form makes one `crypto.randomUUID()` per submission and reuses it for retries of that submission. `landed.walkIn` is replaced by the retry.

## Not done
- No migration.
- No website change.
- The prototype is not in CI's suite list. It runs on demand: `PSQL="sudo -u postgres psql" bash supabase/prototypes/walkin_request/test.sh` after `supabase/tests/run.sh`.
