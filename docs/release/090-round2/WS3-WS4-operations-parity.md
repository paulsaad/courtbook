# Round 2 — WS3 club-management operational audit and WS4 website/mobile parity (Aux, 16 Dec)

Code audited: mobile = #502 `eb0375e7` (successor `aux/090-ota-3` changes only the Courts map); website = frozen
`58318699` `src/app/staff/[slug]/`, with Main's answers on #486 (16 Dec 02:03Z). Nothing below changes code.

## Method (new evidence)

1. **Every backend call each side makes**, extracted mechanically from source (`/tmp/campaign/r2/ws34-rpcs.txt`):
   the mobile desk makes 62 distinct calls, the website staff portal 134 (it includes player, admin and setup pages);
   57 are shared. Each difference was then verified by grep (no dynamic call names in either codebase).
2. **Role gating**: mobile `lib/desk/access.ts` `NEED`, website `src/lib/club/portal.ts` `can()` (Main).
3. **Resulting database state and failure behaviour** come from runs on a local 0.9.0 database, not from reading:
   WS1 (7 desk screens, 4 failure kinds, 28 write methods never called on a failed read), WS2 endurance
   (B1–B5, P1–P4, A1 after every 2 minutes), round-1 C1 (64 desk calls × 9 callers).

## WS3 — every mobile club-management screen and action

| Area | Entry point (mobile) | Rank (1 rec · 2 mgr · 3 own) | Backend call(s) | Resulting state | Failure handling / recovery | Evidence |
|---|---|---|---|---|---|---|
| Overview | Club workspace tab 1 (`/desk/overview`) | 1; money tiles 2 | `club_overview`, `club_courts_free_now`, `desk_bookings`, `desk_marks`, blocks | read only | failed read: "couldn't load" + Try again; never "no bookings" (#502 F-C6-1) | WS1 sweep, `deskQualification` |
| Calendar | tab 2; Overview "Today's calendar" | 1 | `desk_bookings`, `desk_marks`, blocks, `desk_day_version` (live 3 s) | read only | live poller: back-off 6→30 s, nothing in background, refusal closes the screen in one poll | `deskLivePoller` 17 tests; WS7 revocation-in-background (local DB) |
| Bookings (find) | tab 3 "Find" | 1 | `club_find_bookings`, `club_customers`, `club_customer_bookings` | read only | as above | WS1 |
| Walk-in | Overview "New booking"; tap a free cell; More | 1 | `staff_book` (request id), `booking_quote`, `desk_walk_in` check/withdraw | one booking per request id (B2) | lost answer: "Not confirmed yet" → Check / Withdraw (same id); never a second booking | WS2 A1 walk-in (fixed harness), C3 |
| Booking sheet: arrive, undo, no-show, undo, notes, move, propose time, cancel (guest/club), cancel after arrival | tap a booking | 1 (`booking_actions`) | `mark_arrived`, `undo_arrived`, `mark_no_show`, `undo_no_show`, `register_late_arrival`, `add_booking_note`, `quote_move`, `move_booking_priced`, `propose_reschedule`, `club_cancel_booking`, `club_cancel_after_arrival` | status + cancelled_at together (B4) | each action re-reads; a lost answer never says "saved" | WS2 B4, C1 |
| Close a court / reopen | Overview shortcut; More; calendar closed cell | 1 | `staff_block`, block delete | block row; no booking inside an earlier closure (B5) | refused → reason; lost → re-read | WS2 B5 |
| Desk payments | booking sheet "Record a payment at the desk"; More "Today's money" | 1 | `record_reception_payment` (request id + seen ledger_rev) | ledger row once (P4), within price (P1) | record stored on the phone BEFORE sending; "uncertain" → Check; damaged store → payments paused (owner/manager reconcile) | WS2 P1–P4, C3 |
| Payment history and voids | booking sheet history | 1 (own payments only, 24 h) | `club_booking_ledger`, `void_reception_payment` | one void per payment, exact reversal (P2) | lost answer → re-reads ledger, never resends | WS2 P2 |
| Cash drawer | More "Today's money" | 1 | `my_cash_session`, `open_cash_session`, `close_cash_session` | drawer attribution (P3) | server refuses payment into a closed drawer | WS2 P3 |
| Daily closing | More "Daily close by staff" | 1 own; 2 all | `club_staff_close`, `club_staff_close_check` | read + close | blind count explained | C1 |
| Reports | More "Reports"; Overview "Reports" | 2; money 2 | `club_usage_report`, `club_period_report`, `club_period_totals` | read only | see F-R2-DST-2 for the repeated hour | WS5 |
| Settings | More "Club settings" | 1 view; 2 hours edit | `club_hours_week`, `club_set_hours`, `club_date_exceptions`, `block_series` | hours rows | courts and prices: website (stated on screen) | C1 |
| Team | More "Team" | 2 | `club_staff_list`, invitations, `club_set_role`, `club_remove_member` | membership rows | removal takes effect at the next desk call (WS7) | WS7, C1 |
| Club switching | More "Switch club" (only with 2+ memberships); workspace picker | — | `my_clubs` | selection on the phone, scoped to the account | account change drops the selection and unconfirmed walk-ins | `accountIsolation` |

**Hard to discover (recorded, no change proposed — design is preserved):**
- D1 **Walk-in from the calendar** is a tap on an empty cell; nothing on the grid says so. The Overview "New booking" shortcut is the discoverable path.
- D2 **Voids** live in the booking sheet's history, not on "Today's money".
- D3 **Arrival / no-show** buttons appear only around the booking's time (`ci.*` rules); a receptionist looking earlier sees none.
- D4 **Daily close by staff** sits under More with "Hours & closures" and "Club settings", not next to "Today's money".
- D5 **Switch club** appears only with two or more memberships (correct; noted for the checklist).

## WS4 — parity matrix

Classification: **I** intentional (recorded decision) · **M** missing on one side · **D** defect · **Q** needs Paul's decision.

| Row | Website | Mobile | Class | Note |
|---|---|---|---|---|
| Role rules | `can()`: overview, calendar, bookings, customers, money_record = 1; money_totals, reports, money_reports, setup, team, profile = 2; payments = 3 | `NEED`: today, calendar, find, walk_in, booking_actions, money_record, settings_view, close_court = 1; money_totals, reports, money_reports, settings_edit, team = 2 | same | the server enforces either way (C1: 64 calls × 9 callers) |
| Booking / cancel rules | server only | server only (`cancelRule.ts` only chooses which button to show from the server's answer) | same | |
| Money calculations | server; `format.ts money()` | server; `usd()` | same | WS2 P1–P4 on the mobile path |
| Report periods | today, yesterday, 7 days, next 7, custom ≤ 93 days | named periods (Mon–Sun weeks) + custom; manager window | I | different presets, same server function and limits |
| Staff attribution | `recorded_by = auth.uid()` | same server rule | same | WS2 P3 |
| Dates | `clubLocalToUtc` (date-fns-tz) | `clubLocalToUtc` (device-zone based, F-C5-2) | D (low) | proposed shared device-independent helper, 0 mismatches / 52,608 pairs; Main: optional, not 0.9.0 |
| Repeated autumn hour | wall-minute rows: one 23:00 hides the other | same | D (medium, latent) | F-R2-DST-1; both sides; options A/B for Paul (WS5); next occurrence 30 Oct 2027 |
| Close the whole club for a day (`close_club`) | yes | no (per-court closures and weekly closures only) | M → Q | |
| Owner money entry / owner closes another's drawer / open drawers list | yes (`owner_money_entry`, `owner_close_cash_session`, `club_open_drawers`) | no | I | 11 Dec decision: owner refunds, waivers, adjustments website-only for the pilot |
| Cancelled bookings list (`desk_cancelled_bookings`) | yes | no list; a cancelled booking opens from Find | M → Q | |
| Remove guest details (`club_remove_guest_details`) | yes | no | M → Q | privacy request handling; website is enough for the pilot? |
| Coach requests, setup preview, onboarding | yes | read-only setup state; rest website | I | "everything else on the website" (11 Dec) |
| Payouts / refunds due (`payments/`, owner) | yes | no | I | rank 3, website |
| Late arrival (`register_late_arrival`) | no | yes | M → Q | the website cannot register a late arrival |
| Reschedule proposals (`propose_reschedule`, `withdraw_reschedule`, `desk_reschedule_proposals`) | no (Main lists `propose_reschedule` as a server rule; no website call found in `src/`) | yes | M → Q | a proposal made on the phone cannot be withdrawn on the website |
| Attendance list (`club_booking_attendance`) | no | yes | M (low) | who registered each arrival |
| Navigation app → site | `websiteFor`: setup, settings, team, money (manager+; receptionist gets the role answer) | links shown by rank | same | #500 fixed the website bar only; mobile not affected (confirmed both sides) |

No row is a 0.9.0 blocker. The four **Q** rows are product decisions; nothing was implemented (brief: "Do not implement missing features").
