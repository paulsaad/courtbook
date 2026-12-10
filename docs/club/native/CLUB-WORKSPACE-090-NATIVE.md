# MatchSlot 0.9.0 (Track B): native club workspace (Aux, 9–10 Dec)

**Status:** branch `club/090-native` (draft PR #401). Not part of 0.8.0 or candidate 8. Nothing is merged, built, deployed or activated.

**Contract.** The app now calls Main's authoritative 0.9.0 contract, `docs/club/090/CONTRACTS.md` on `club/090-portal` (#397, drafts 0140–0142 at `35a83fb3`), and the 0.8.0 desk functions the website calls. The names and answers I had proposed on 9 Dec (`my_club_memberships`, `desk_find_bookings`, `club_dashboard`, the 5-argument payment, an aggregated `club_money_day`) are **withdrawn**: each had an equivalent in Main's contract. No new backend function is requested except one (§4).

## 1. Screens and what each runs on

| Area | Screen | Functions | State |
|---|---|---|---|
| Entry, club choice | `app/desk/index.tsx` | `my_clubs` | Real (drafts). `[]` for a player and for an admin |
| Overview | `(ws)/overview.tsx` | `club_overview` (counts, occupancy, open now, money by role); `club_courts_free_now`, `desk_bookings` | Real. Money only when the server sends it (`not_permitted` for reception) |
| Calendar | `(ws)/calendar.tsx` | `desk_bookings`, `blocks` | Real (unchanged) |
| New booking | `walk-in.tsx` | `booking_quote`, `club_recent_guests`, `staff_book_req`, `desk_request_outcome`, `desk_withdraw_request` | Real (unchanged) |
| Booking detail | `booking/[id].tsx` | `club_booking_contacts`, `desk_payment_states`, `quote_move` → `move_booking_priced`, `club_cancel_booking`, `mark_no_show` | Real; "Record a payment" opens Money on the booking's club day |
| Find | `(ws)/find.tsx` | `desk_bookings` + `club_booking_contacts` (next 7 days, the website's matcher); `club_customers` | Real |
| Money | `money.tsx` | `club_money_day` (rows per booking), `my_cash_session`, `open_cash_session`, `close_cash_session`, `record_reception_payment` (4 arguments), `club_period_report` (one club day, manager+) | Real (drafts). Safety: §2 |
| Reports | `reports.tsx` | `club_usage_report`; `club_period_report` (per day) | Real (drafts), manager and up |
| Team | `team.tsx` | `club_staff_list` + `club_staff`, `club_invitations_list`, `create_club_invitation`, `confirm_club_invitation`, `revoke_club_invitation`, `club_set_role`, `club_remove_member` | Real (drafts) |
| Join a team | `join.tsx` | `accept_club_invitation` | Real (drafts). Paste the link; access only after the club confirms |
| Close a court, settings | `close.tsx`, `settings.tsx` | `staff_block`; `clubs`, `courts` | Unchanged |

What each role is **offered** (`lib/desk/access.ts`) is the website's `can()` table: reception 1 (desk, payments), manager 2 (+ money totals, reports, closures, settings, team), owner 3. The server decides again on every call; a manager's money window is the server's setting (D-M1), and the app asks only for what that window allows.

## 2. Money: what is protected, and how far

**Review 10 Dec (first round), BLOCKER fixed:** the request id is no longer only in memory (see the control P4-CONTROL, which reproduces the old double payment on Main's database).

**Now** (`lib/desk/payments.ts`, `lib/desk/durableStore.ts`; Main's app rules 1–4):
1. The request id is made **once, when the payment sheet opens**.
2. Before the first send it is written to the phone's **secure store**, scoped to **account + club** (request id, booking, cents, method, time, attempts; no personal data). If it cannot be written, **nothing is sent** (`not_sent`).
3. A lost or unreadable answer leaves it **pending**; this phone then takes no other payment for that booking until **Check** re-sends the same id and details. The database answers "already recorded" (replayed) or records it now, once.
4. It is cleared only on a decision: recorded, or a refusal the database checks **after** its id lookup (`more_than_owed`, `paid_online`, `no_open_session`, `bad_amount`, `bad_method`). `forbidden` / `not_found` after an earlier attempt keep it pending. If clearing fails, it stays pending and the next Check replays (safe).
5. **Fails closed (review 10 Dec, second round, BLOCKERS 1–2 fixed).** The record is kept in two slots with a checksum, the header written last; a write interrupted at any point leaves the previous complete record. If the newest record cannot be read with certainty — storage exception, missing or damaged part, bad header, JSON that does not parse, one invalid entry, two entries for one booking — **payments are paused on this phone for this club**, the screen says so, and nothing is sent. The older slot is never used in place of a damaged newer one, and damage is never read as "empty". The only way out is explicit: **Try again**, or **Clear this phone's record** after an owner or manager has checked the money list (a two-step confirmation).
6. **Answer validation (SHOULD-FIX fixed):** exactly one row; `entry_id` a positive integer (number or digit string); `outstanding_cents` a non-negative integer; `replayed` a boolean. Anything else, including nulls, is **uncertain**.
7. **Drawer (SHOULD-FIX fixed):** after an answer the app could not read, opening or closing the drawer never says "nothing changed": the app re-reads `my_cash_session` and says what the server shows (open / closed / still open / could not re-read). Only database refusals are reported as "the server refused".

**What it does NOT protect (item 5).** The lock is **this phone's, for this account**. It is not a booking-level lock across receptionists, phones or the website. Across them, the database guarantees one entry per request id and never more than the booking owes (`more_than_owed`, under the booking lock). It does **not** stop two people each recording a separate partial payment for the same money, as long as together they stay within what is owed. Example: phone A sends $20, the answer is lost and it never arrived; receptionist B records $20 for the same cash; A's Check then records $20 too (total $40 of $48 owed). Proposal to Main on #397: an expected-outstanding check (`p_expected_outstanding_cents`) so a payment is recorded only if the booking still owes what the sheet showed. A stale Check would then be refused (`outstanding_changed`) and settled as "not recorded".

**Report columns:** every R3 column is shown separately; the app never adds rows together (period totals requested from Main on #397).

## 3. Evidence

| Check | Result |
|---|---|
| `e2e/club090/run.sh` — the app's own `serverSource` and `payments.ts` against Main's drafts 0140–0142 (`35a83fb3`) + fixture on the local disposable API, real JWT sign-ins (owner, manager, reception, player, admin) | **64/64** (incl. P4-CONTROL; P13 unreadable store and unwritable store send nothing; D2b drawer re-read after a lost answer) |
| `__tests__/deskPayments.test.ts` | 53/53: storage exception on read (storage, nothing sent) and on write (not_sent, nothing sent); missing, damaged chunk and damaged header in the newest record → unreadable, older slot NOT used; bad JSON, wrong shape, one invalid entry, unknown method, duplicate booking → unreadable; app killed at every storage step of a write → previous or new record, never empty or damaged; killed while clearing → stays pending, replays; explicit clear; 14 malformed answers stay uncertain; lost after commit, lost before arrival, app killed (stored id reused by a new sheet), navigation away, changed details blocked, partial payments, simultaneous taps, account switch, access lost, write-before-send, stored fields, answer shapes |
| `__tests__/desk.test.ts`, `deskAccess.test.tsx` | 58/58: drawer after an unclear answer, custom report period; role table, `my_clubs` mapping, exact call arguments for every 0.9.0 function, version-1 answers only, sample server rules; payment pending outlives sign-out for its own account only |
| Full mobile jest on the branch | 2761 pass; 2 fail = `privacyManifest` (the older base artifact on this branch; passes on the integration tree) |
| Rendered (web export, sample club, A17 412×915 and iPhone 11 414×896) | 32 screens × 2 sizes, 0 page errors; 9 deep links (incl. `/desk/team`) land on the entry; `screens/`. The "payments paused" state is tested, not screenshotted (the web sample cannot damage the phone store) |

The 61 journeys: memberships per role (owner of two clubs, manager also owner elsewhere, admin `[]`); overview money by role; usage (`range_too_long` at 94 days); period (owner 7 days, manager refused 7 days, allowed 2); customers; money rows; drawer open/twice/close with note rule and server difference; payments P0–P12 (no drawer, committed-then-lost, blocked change, restart replay, lost-before, partial then `more_than_owed`, 8 simultaneous sends = 1 row, another account's resend `request_conflict`, array answer, another club's booking `forbidden`, role removed after a lost answer stays pending and replays once restored, re-read after paying); team T1–T12 (invite, single use, masked contact, confirm, role change, manager limits, remove, revoke).

**Also found:** the B9 sign-out test in `deskAccess.test.tsx` passed without proving anything — secure storage is a no-op under jest, so "walk-ins forgotten" was checked on an empty store. It now uses an in-memory store, and passes.

**Visual changes (review 10 Dec):** one recovery message and one Check per unconfirmed payment (in the open sheet, otherwise in the list at the top); "✓ Fully paid" when nothing is owed; "Receptionist" everywhere; role changes and removals need an on-screen "Yes, …" step; reports have court and sport filters (court use) and a custom period of up to 93 club days; court closures are their own figure, separate from no-shows. The desk re-reads everything when the app returns from the background; the money list re-reads every 30 s while open.

## 4. Requests to Main
- **Period totals.** One server total per period for `club_period_report` (a total row, or `club_period_totals(p_club, p_from, p_to)`), so the app can show period money without adding rows. Until then the app shows per-day rows only.
- **Cross-device partial payments.** Expected-outstanding check on `record_reception_payment` (§2, item 5).
- **Invitation link in the app (later).** The link format `/club-invite#<token>` is kept; opening it straight into the app needs associated-domain / app-link configuration (not changed here). Until then the invitee pastes the link on Join.

## 5. Decisions (still pending Paul; unchanged by this work)
The reviewer's product decisions and Main's D-M1 (manager money window), D-R1 (role rules), D-A1 (admin change path), RM6/RM7 (what a cancellation or no-show owes) stay open. The app reads each from the server, so none needs an app change.

## 6. Remaining club work
- **Public club page** (player side): not started in this round.
- **Notifications and realtime races:** the desk now re-reads on return from the background and every 30–60 s; a server change channel (`09-SYNC`) is still to come. Races between desks are decided by the database (P7, P8).
- **Push off:** the club workspace uses no push at all; nothing in it registers for or depends on notifications.
- **Accessibility:** labels on every money line, status and figure; radio groups on chips; confirmation text read as an alert. TalkBack and VoiceOver pass on a phone still to do.
- **Performance:** the money list renders each day's bookings at once (tens of rows); a virtualised list if a club has hundreds a day.
- Arabic and right-to-left; physical-device pass.
