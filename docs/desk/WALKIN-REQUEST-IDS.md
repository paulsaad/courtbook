# Desk walk-in request ids (0128): proposal for review

**Status:** implementation-ready, draft PR. Not approved, not in any candidate.
**Priority:** P1-high. It must be fixed before a real club relies on the reception desk (see "Before a real club").

## The defect (reproduced in `supabase/tests/desk/walkin_requests.sh`, scenarios 1–7)

After a lost answer, the desk guesses whether its walk-in landed by looking for a booking with the same court, time and name (`desk_walk_in_landed`).

| # | What happens | Today | With 0128 |
|---|---|---|---|
| 1 | Two receptionists enter identical details at once | The one whose request failed is told **landed**. It was the other's booking | The losing request created nothing, and the desk says so truthfully |
| 2 | A success whose answer is lost | landed (right) | The retry returns **the same booking** (`replayed`) |
| 3 | R1's attempt never landed, and R2 books identical details meanwhile | R1 is told **landed** (wrong) | R1's request: no booking |
| 4 | R1's booking is cancelled, then replaced by an identical walk-in | **landed** (wrong: it is the replacement) | R1's own booking, status `cancelled` |
| 5 | Double click | The second click shows **"slot taken"** | One booking; both clicks get it |
| 6 | Network retry after success | **"slot taken"** | The same booking |
| 7 | The booking is moved, then R1 recovers | **"not saved"**, so R1 books again: **two bookings for one customer** | The moved booking; one booking |

Scenario 7 holds two courts for one customer, so one slot is lost to other players. Scenarios 1, 3 and 4 mislead staff about whose booking is whose.

## Request lifecycle (W1–W10, P1–P7)

| Question | Rule | Check |
|---|---|---|
| Identity | One UUID per **submission**, made by the browser. Every retry of that submission reuses it. Any changed detail (court, start, end, name, phone, club) makes a new id. Spacing inside the name is not a change | W1, website `requestFor` tests |
| Ownership | The row records the account that asked. A replay from another account gets `request_conflict`, and the booking is not revealed | P2, W4 |
| Scope | Per club. The same id in another club is a different request | W5 |
| Payload consistency | SHA-256 of the normalized request: court, start and end instants, name, phone. The same id with other details gets `request_conflict` and nothing is booked | P1 |
| Repeated or concurrent requests | An advisory lock on (club, request): the second call waits, then returns the first's booking. 6 concurrent calls give 1 booking | W6 |
| Lost answer after commit | The desk asks `desk_request_outcome(club, request)`, which serves the asker only. If the request landed, it **says "Saved"**, because it is this request's own booking | website test 1; P3, P4 |
| Cancellation, rescheduling | A replay returns the booking as it is now (cancelled, or moved). It is **never re-created** | 4, 7 |
| Refused attempt | Nothing is recorded, so the retry of that submission may book once the slot is free | W3 |
| Role or account changes | Authorization is checked on **every** call, replays included. Removed staff get `forbidden`; re-added staff get the same booking, never a second one | P5, W7 |
| Id collision | Random 122-bit ids. A collision inside one club is treated as reuse (`request_conflict`) | P1, P2 |
| Malicious reuse | `request_conflict` reveals neither the booking nor its details | W4 |
| Delayed retry after the booking ended | Returns the ended booking; nothing new is booked | W2 |
| Retention | A row is removed only once it is 7 days old **and** its asked start is over a day gone. `staff_book` refuses starts over 2 hours old, so a pruned request can never be replayed into a second booking. The tidy-up is bounded (20 rows per call) and needs no worker | W8 |
| Not a credential | The id grants nothing: every call re-checks staff rights, and the answer is limited to the asker's own booking | P5, W4, W7 |

## Compatibility

**Database.**
- New: the table `staff_book_requests` (RLS on, no grants), `staff_book_req(…, p_request)` and `desk_request_outcome`.
- `staff_book` and `desk_walk_in_landed` are unchanged, so builds without ids keep working (W9).
- No existing row changes.

**Website.**
- `walkInRequest.ts` and the walk-in path in `DayCalendar.tsx` use the new call.
- If the function does not exist yet (`PGRST202`, the database predates 0128), the website falls back to the old call and the old check.
- **The website may therefore be deployed before or after the migration.** Old-path tests: 172. New-path tests: 5 component tests and 7 unit tests.

**Native app (Aux).** No desk features, so it is not affected.

**M1 / club roles.**
- The function checks `is_staff_of`. When roles land (C1), it becomes `club_can(club, 1)`, receptionist rank, in the same rewrite as `staff_book`.

## Operational implications

- One small row per desk walk-in, tidied up automatically.
- No new worker, no new secret, no configuration.
- At 100 walk-ins per day per club, about 3,000 live rows per club.

## Before a real club

- Scenario 7 needs a lost answer, then a move, then a re-entry. That is rare, but with patchy reception Wi-Fi it is plausible, and it double-books a customer.
- Scenarios 1, 3 and 4 make the desk misattribute bookings.
- **Recommendation:** release 0128 with the website before any club operates the desk for real. It is outside the 0.8.0 scope (confirmations, push, M1), so it is not in candidate 2. It is independent of 0.8.0 and can follow it directly.

## Controls (each must fail; proves the tests can see the defect)

- `CONTROL=noledger` accepts the id but records nothing: scenarios 2, 4, 5, 6, 7 and P1, P2, W1–W4, W6–W8 fail.
- The pre-0128 website path is exercised by `DayCalendar.lostAnswer.test.tsx` (unchanged).
