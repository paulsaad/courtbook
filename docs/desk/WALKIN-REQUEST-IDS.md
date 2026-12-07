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
| Identity | One UUID per **submission**, made by the browser and **written to the browser's storage before the request is sent**. Every retry reuses it, including after a refresh, closing and reopening the tab, or from another tab of the same browser (same club, same details). Any changed detail (court, start, end, name, phone, club) makes a new id. Spacing inside the name is not a change | W1, website `requestFor` tests |
| Ownership | The row records the account that asked. A replay from another account gets `request_conflict`, and the booking is not revealed | P2, W4 |
| Scope | Per club. The same id in another club is a different request | W5 |
| Payload consistency | SHA-256 of the normalized request: court, start and end instants, name, phone. The same id with other details gets `request_conflict` and nothing is booked | P1 |
| Repeated or concurrent requests | An advisory lock on (club, request): the second call waits, then returns the first's booking. 6 concurrent calls give 1 booking | W6 |
| Lost answer after commit | The desk asks `desk_request_outcome(club, request)`, which serves the asker only. If the request landed, it **says "Saved"**, because it is this request's own booking | website test 1; P3, P4; browser J1–J3 |
| Refresh, close/reopen, second tab | The stored id is reused; Check or a resubmission returns the same booking ("Already saved") | browser J2, J3, J4 |
| Never sent (network down) | Check says not saved; Book it now sends the same id once | browser J7 |
| Double click | One booking | browser J9 |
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
- **No silent fallback.** If the function is missing (`PGRST202`), the desk refuses to book and says "This desk cannot book safely right now (MatchSlot's database needs an update). Nothing was booked." The old call is used only when the build sets `NEXT_PUBLIC_DESK_LEGACY_BOOKING=1`, which is meant only for a website deployed in front of a pre-0128 database, and is removed once 0128 is applied. So a deployment mismatch on a database expected to support ids cannot quietly switch the protection off.
- **Deployment order:** apply 0128 first, then deploy the website without the flag. (Website first is possible only with the flag set, and then the protection is off until the flag is removed.)

**Unresolved submissions on the desk.**
- An uncertain submission stays in the browser (key `matchslot.desk.walkins.<club>`) until it is resolved.
- On every load the calendar shows "Not confirmed yet: a walk-in for … — Check / Book it now / Discard".
  - **Check** asks `desk_request_outcome`: saved → resolved; not saved → offers **Book it now**, which re-sends the **same** id (it can never book twice); network down → stays.
  - **Discard** drops it (the receptionist decides it is not wanted).
- Entries older than 24 hours are dropped with a notice to check the calendar before re-entering; the server keeps the request row for 7 days, so within a day a retry is always a replay.
- Storage that is unavailable or corrupted falls back to memory for that tab (the old protection within one page; noted as a limit).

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

## Browser journeys (`supabase/tests/web_e2e/walkin_ids.mjs`, real website + database)

Lost answers are made by letting the request reach the database and dropping its answer.

| Step | Scenario | Database assertion |
|---|---|---|
| J1 | lost answer, calendar unreadable | 1 booking; submission kept in storage |
| J2 | reload → Check | still 1 booking; resolved |
| J3 | close the tab, open a new one → Check | 1 booking |
| J4 | second tab with its sheet open submits the same details | 1 booking, 1 request row, "Already saved" |
| J5 | moved by someone else before the check | 1 booking (the moved one) |
| J6 | cancelled before the check | 1 booking, cancelled; not re-created |
| J7 | never reached the server → Check → Book it now | 1 booking under the **stored** request id |
| J8 | receptionist removed before the retry | 0 bookings |
| J9 | several rapid clicks | 1 booking |
| J10 | stored submission older than a day | dropped with a notice |

Multiple receptionists (different accounts) are database scenarios P2 and W4: another account's reuse is `request_conflict`; two receptionists entering the same customer separately get two ids, and the court's exclusion constraint refuses the second (`slot_taken`). Retention expiry is W8.

## Controls (each must fail; proves the tests can see the defect)

- `CONTROL=noledger` accepts the id but records nothing: scenarios 2, 4, 5, 6, 7 and P1, P2, W1–W4, W6–W8 fail.
- The pre-0128 website path is exercised by `DayCalendar.lostAnswer.test.tsx` (with the legacy flag set).
- Browser: `staff_book_req` revoked → `staff_calendar` fails at S2a; `desk_request_outcome` revoked → `walkin_ids` fails at J2b (`WITH_CONTROL=1`).

## Final verification (7 Dec, §3 and §4)

**Digest (review §3).** The request digest is now SHA-256 of a JSON array `[court, start epoch, end epoch, name, phone]`, not `|`-joined text. Before, a `|` inside a name or phone could make two different requests share a digest: "A|B" + "C" and "A" + "B|C". Tests:
- **S1:** separators and quotes inside values.
- **S2:** the same id re-sent with the separator moved now gets `request_conflict`.

**Discard without duplicates (§4).** Discard is offered only after Check says "not received". But an answer can be lost while its request is still travelling. If such a request landed after the Discard and the receptionist re-entered the guest on another court, the guest would be booked twice.
- Discard now calls `desk_withdraw_request`, under the same per-request lock that `staff_book_req` holds while booking.
- **D2, D3:** if the request already landed, or is being booked at that moment, its booking is returned. The desk says "Not discarded: that walk-in was saved".
- **D1:** otherwise the id is closed, and a request arriving later is refused with `request_withdrawn`.
- **D4:** only the asker can withdraw, and only staff of that club.
- In the browser: J12 (late request refused) and J13 (one that landed is reported saved).

**No guest data kept for other accounts (§4).**
- Unconfirmed walk-ins are stored per club **and per staff account** (`matchslot.desk.walkins.<club>.<staff>`).
- Opening the calendar removes every other account's list for that club, and the pre-§4 unscoped list, from the browser (J11).
- A guest's name and phone are kept only because "Book it now" must re-send exactly what was asked. They are stored once, and removed:
  - when the outcome is known;
  - after 24 hours;
  - when another account opens the calendar on that browser.
- Consequence for the first account: its reminder is gone from that browser. Its submission is either in the calendar (it landed) or nowhere. Re-entering it on the same court and time cannot double-book: `slot_taken`.

**Cases and where they are proved.**

| case | database (`desk/walkin_requests.sh`) | browser (`walkin_ids.mjs`) / unit |
|---|---|---|
| refresh | — | J2 |
| tab closed, reopened | — | J3 |
| browser closed and reopened (storage survives) | — | J3 (new page, same profile), unit "after the page is opened again" |
| account switching | P2, W4 (another account's id: `request_conflict`) | J11 |
| staff revoked | P5, W7 | J8 |
| changed input | P1, M2 (`request_conflict`) | unit `requestFor` (new id) |
| moved | 7, W2 | J5 |
| cancelled | W3 | J6 |
| lost response | 2, 4, 5, W6 | J1, J7 |
| multiple receptionists | 1, M1 (separate ids: `slot_taken`), W4 | J4 (two tabs) |
| explicit discard | D1–D4 | J12, J13, unit (Discard saved / offline kept / never received) |

**Migration and compatibility.**
- **0128 must be applied before this website is deployed.**
- On a database without 0128, the website refuses walk-ins (`desk_update_required`; nothing booked). The exception is a build with `NEXT_PUBLIC_DESK_LEGACY_BOOKING=1`, which uses the old `staff_book` path without duplicate protection.
- 0128 changes no existing row, and `staff_book` is unchanged, so the current website keeps working after 0128 (W9).
- The digest change and `desk_withdraw_request` stay within 0128. It is provisional and applied nowhere, so no stored digest changes meaning.
