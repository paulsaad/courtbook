# MatchSlot 0.9.0 — club workspace: database contracts for the app (Aux)

Status: DRAFT. Nothing here is applied anywhere. Source: `supabase/drafts/0140_club_roles.sql`,
`0141_club_money.sql`, `0142_club_portal_reads.sql` (branch `club/090-portal`). The website (`src/app/staff/[slug]/*`)
uses exactly these calls; the app should use the same ones so both show the same numbers.

Samples: `supabase/tests/club090/contracts/*.json` are the REAL answers of these functions on the synthetic club090
fixture, as each role (made by `supabase/tests/club090/contracts.sh`). Values move with the clock; **the keys, types and
refusals are the contract.** Every jsonb answer carries `"v": 1`; a breaking change bumps it.

## Common rules

- Call through PostgREST RPC as the signed-in user (`authenticated`). `anon` has no execute grant on any of them.
- A club the caller is not a member of answers `forbidden` — the same answer as "member, but rank too low". The app must
  not distinguish "doesn't exist" from "not yours".
- Platform admin (`is_admin()`) passes the club READ gates but is NOT a club member: `my_clubs()` lists nothing for an
  admin, overview money is `not_permitted`, and the website shows the not-found page under `/staff/<slug>`. D-A1
  (decided 11 Dec): read-only; no club change and no money operation by admin status alone (platform duties excepted).
- Times are `timestamptz` (UTC on the wire); days (`day`, `from`, `to`) are the CLUB's local date. Show times in the
  club's `timezone` (from `my_clubs`/`club_overview`), never the phone's.
- Money is integer cents, USD only (`currency: "USD"`). Minutes (`*_min`) are numerics and may carry `.0`.
- Ratios (`occupancy`, `ratio`) are 0–1 with 4 decimals, or `null` when nothing was open.

## Roles (draft 0140)

| rank | role | |
|---|---|---|
| 3 | owner | everything, incl. money history, refunds and adjustments, team |
| 2 | manager | club set-up, reports, money for today and yesterday (club days) |
| 1 | receptionist | calendar, walk-ins, bookings, customers, recording payments into their own drawer |

## Reads

| Function | Min rank | Answer | Sample |
|---|---|---|---|
| `my_clubs()` | — | rows `{club_id, slug, name, role, rank, timezone, payment_mode, published, is_demo}`; `[]` for a player | `my_clubs.*` |
| `club_overview(p_club, p_day default club today)` | 1 | jsonb: `today{confirmed, still_to_come, walk_ins, app, being_paid, cancelled, no_shows}`, `free_now`, `occupied_now`, `closed_now`, `closures_today`, `courts_active`, `is_open_now`, `open_time`, `close_time`, `occupancy_today{booked_min, available_min, ratio}`, `upcoming_7d`, `recent[≤12]{event: booked\|cancelled, at, start_at, court, customer, source, status, booking_id}`, `money` | `club_overview.*` |
| — `money` (inside overview) | — | `{state: "not_permitted"}` for rank 1; `{state: "not_recorded"}` when the club has never recorded a payment; else `{state: "recorded", currency, cash_cents, card_cents, outstanding_today_cents, refunded_cents}` | |
| `club_usage_report(p_club, p_from, p_to, p_court?, p_sport?)` | 2 | jsonb `{from, to, today, totals{bookings, app, walk_ins, cancelled, no_shows, booked_min, available_min, closed_min, occupancy}, days[]{day, ahead, …}, courts[], sports[], hours[]{hour, booked_min, available_min, occupancy}}`; range ≤ 93 days else `range_too_long`; `bad_range` if `p_to < p_from` | `club_usage_report.*` |
| `club_customers(p_club, p_search?, p_limit 50)` | 1 | rows `{customer_key, kind: player\|guest, name, phone, bookings, upcoming, cancelled, no_shows, booked_min, last_visit, next_visit}` — only people who booked at THIS club | `club_customers.*` |
| `club_find_bookings(p_club, p_search, p_limit 30, max 100)` | 1 | R1 Find on every date (draft 0142, 10 Dec): rows `{booking_id, court_id, court_name, start_at, end_at, status, source, name, phone, upcoming}` over the last 93 days and everything ahead, upcoming first (soonest), then the past (latest). A search of only digits and phone punctuation is a phone (3+ digits); anything else a name (2+ characters; `%` and `_` are letters). Shorter: `search_too_short`. Same contacts as the desk's list | `club_find_bookings.*` (`test.sh` F1–F5) |
| `club_money_day(p_club, p_day)` | 1 | rows per booking that day `{booking_id, court, start_at, end_at, status, source, customer, phone, played, price_cents, due_cents, paid_cents, refunded_cents, outstanding_cents, refund_due_cents, paid_online}, ledger_rev}` | `club_money_day.*` |
| `my_cash_session(p_club)` | 1 | `[]` or one row `{session_id, opened_at, float_cents, cash_in_cents}` — the caller's own open drawer; `cash_in_cents` is the net cash into it: cash payments and voids, minus cash refunds paid from it (10 Dec, RM11 `drawer`) | `my_cash_session.*` |
| `club_period_report(p_club, p_from, p_to)` | owner: 93 days; manager: the last `club090.manager_money_days` club days (93; D-M1 decided 11 Dec) | rows per club day `{day, bookings_made, bookings_played, bookings_upcoming, no_shows, cancelled, late_cancellations, reserved_future_cents, earned_cents, cash_received_cents, card_received_cents, online_received_cents, platform_fee_cents, refunds_at_club_cents, refunds_online_cents, waived_cents, adjustments_cents, outstanding_cents, settled_cents}`. **earned** = court price of that day's bookings that are chargeable now (played and finished, no-show, late cancellation by the player); **reserved_future** = confirmed bookings of that day not yet finished (never earned, never owed); **outstanding** = what those chargeable bookings still owe; money columns are by the day the money was recorded; **waived** is debt given up, not money | `club_period_report.*` |

"Owes" (`due_cents`) = the court price for a booking that is played, a no-show, or cancelled inside the cut-off
(RM6, RM7 — open for Paul); a booking cancelled before the cut-off, or by the club/platform, owes 0.

## Changes

| Function | Min rank | Answer / refusals |
|---|---|---|
| `open_cash_session(p_club, p_float_cents)` | 1 | session id; `session_already_open`, `bad_amount` |
| `record_reception_payment(p_booking, p_amount_cents, p_method cash\|card, p_request uuid, p_seen_outstanding_cents, p_seen_ledger_rev)` | 1 | an **array** of one row `[{entry_id, outstanding_cents, replayed}]` (sample corrected 10 Dec). **`p_seen_outstanding_cents` and `p_seen_ledger_rev` are required** (10 Dec): the amount owed and the booking's ledger revision the screen showed (`club_money_day.outstanding_cents`, `.ledger_rev`). The revision catches a different history with the same amount (a payment and its void; a payment and a dearer move). If the booking now owes anything else (a payment from another screen or device, a waiver, a price change), the answer is `payment_changed_elsewhere` and nothing is written: show the new amount and let the person decide again; a genuine further partial payment is then sent with the new amount. Either missing → `seen_required`. A replay of the same request is answered before these checks. **Idempotent by `p_request`**: the same request (booking, amount, method, author) again returns the first answer with `replayed: true` and adds nothing; the same id with anything different, or used by another kind of entry → `request_conflict`. Methods: **`cash` and `card` only** (anything else `bad_method`). Refusals: `more_than_owed` (also when nothing is owed), `paid_online`, `no_open_session` (cash only), `bad_amount`, `bad_method`, `request_required`, `forbidden`, `not_found` |
| `void_reception_payment(p_entry, p_reason, p_request)` | 1, own entry | void entry id; the same request (payment, reason, author) again returns the same id, **even after the drawer closed or 24 h passed**; a new void must meet both rules. Refusals: `not_your_entry`, `too_late_ask_owner` (> 24 h), `session_closed_ask_owner`, `already_voided`, `reason_required`, `refunded_ask_owner` |
| `owner_money_entry(p_booking, p_kind, p_amount_cents, p_method, p_reason, p_request, p_session default null)` | 3 | entry id; `p_request` required. The same request (booking, kind, amount, method, reason, drawer, author) again returns the same id; anything different under that id → `request_conflict`. `p_method`: `cash`/`card` for a refund (default cash), none otherwise. `p_session` (added 10 Dec, optional): the open drawer a **cash** refund is paid from, only when `club090.cash_refund_source = 'drawer'` (RM11, open; draft value `outside_drawers`). Refusals: `more_than_refund_due`, `bad_kind`, `reason_required`, `bad_session` (a drawer on a card refund or a non-refund), `session_required` (setting `drawer`, cash refund without a drawer), `refund_outside_drawers` (setting `outside_drawers`, a drawer named), `session_closed`, `not_found` (drawer of another club) |
| `close_cash_session(p_session, p_counted_cents, p_note)` | 1, own | difference (counted − expected); expected = float + cash payments and voids − cash refunds paid from this drawer. Waits for payments, voids and refunds already in progress on that drawer and counts them; anything later finds it closed (cash: `no_open_session`; void: `session_closed_ask_owner`). Refusals: `session_closed`, `note_required` (counted ≠ expected) |

App rules:
1. Make the request id ONCE when the payment sheet opens (not per tap) and keep it until the answer arrives. A lost
   answer → send the SAME id again, even while the first call may still be running; `replayed: true` means "it was
   recorded the first time" (tested with 24 sessions at once: one row, every answer that row).
2. Never show a payment as recorded until the database answered. No local optimistic ledger.
3. After any change, re-read `club_money_day` (the website does the same); don't patch numbers locally.
4. Recording a payment never charges a card and never starts an online payment. Online payments stay OFF.

## What the app must not do

- Compute occupancy, totals or "owes" itself — read them.
- Call 0.8.0 desk functions with a club id taken from a URL/deep link without first checking `my_clubs()`.
- Show `club_money_day.phone` outside the club workspace or cache it beyond the session.

## Period totals (10 Dec, for Aux)

`club_period_totals(p_club, p_from, p_to)`: one row `{from_day, to_day, days, …every summable column of
club_period_report…}`, the sums over the same days, with the report's permission (it calls the report as the caller).
The website's footer uses it; the app should too, so no screen adds rows up on its own.

## Cancellations and debt (review 10 Dec, S2)

`bookings.cancelled_cause` (`player`, `club`, `platform`, `account_deleted`) is written by every path that cancels a booking
(`cancel_booking`, `club_cancel_booking`, `admin_platform_fault`, `delete_account_data`; the draft refuses to build if any
other function cancels without it). A cancellation whose cause is **not recorded** (every cancellation made before 0141)
is never debt: `booking_money.owes = false`, not a late cancellation, not earned. When 0141 is applied, causes are filled in
only where the data proves them: a MatchSlot-fault decision → `platform`; an online payment the cancellation sent to
`refund_due` with the note `club-caused cancellation` → `club`. Nothing else is guessed.

**Decided at cancellation (review 10 Dec, S2b).** `bookings.cancel_owes` is set by a trigger in the same update that
cancels: `true` for a player's cancellation inside the cut-off in force at that moment (the lesser of the booking's
snapshot and the club's cut-off then), otherwise `false`. It is never recomputed while the booking stays cancelled
(editing the booking, or the club changing its cut-off later, changes nothing); restoring the booking clears it.
`booking_money.owes` for a cancelled booking is exactly `cancel_owes` (NULL, before 0141: not owed).

## The desk: hours, closures, recurring blocks, check-in, live updates (draft 0143, 10 Dec, for Aux)

Nothing existing changes shape: `desk_bookings`, `staff_block`, `mark_no_show(p_booking)` keep their signatures
(`mark_no_show` now also refuses `arrived`). New calls:

| Call | Rank | Contract | Tests |
|---|---|---|---|
| `club_hours_week(p_club)` | anyone who can see the club (anon too) | rows `{isodow 1–7, open_min, close_min, source}`; `source` `week` (a schedule) or `club` (the single pair, every day). Minutes after local midnight; `close_min` 1440 = 24:00. Several rows per weekday possible; a weekday with no row is closed | `desk.sh` H13, H14 |
| `club_hours_on(p_club, p_from, p_to)` | same | per date (≤ 62 days): `{on_date, open_min, close_min, source date|week|club, note}`; a closed date is ONE row with `open_min` null. **Availability must use this**: the old single pair (`clubs.open_time/close_time`) is now only the envelope | H8, H13 |
| `club_set_hours(p_club, p_weekly jsonb, p_dates jsonb, p_dry_run, p_ack_bookings)` | manager+ | see the draft's comment for the JSON. Dry run → the future bookings the change would leave outside the hours (`{booking_id, court_name, start_at, end_at, status, name, verdict}`), nothing kept. Real → refused `bookings_outside_new_hours` unless `p_ack_bookings` equals that number; bookings are never changed. Errors: `bad_hours`, `bad_time`, `hours_overlap`, `date_in_past`, `date_too_far`, `too_many`, `forbidden` | H2–H11 |
| `club_bookings_outside_hours_list(p_club)` | 1+ | the kept bookings now outside the hours (flag them; call the player) | H6 |
| `staff_block_series(p_club, p_courts[], p_isodow, p_start "HH:MM", p_end, p_from, p_until, p_reason, p_dry_run)` | manager+ | rows `{on_date, court_id, start_at, end_at, outcome, booking_id, series_id}`; outcome `ok`/`created`/`past`/`booking`/`block`/`outside_opening_hours`/`not_on_grid`/`bad_duration`. Real call: all or nothing, `series_conflicts` if anything is in the way (≤ 26 weeks, ≤ 20 courts) | S1–S5 |
| `staff_end_block_series(p_series, p_from)` | manager+ | removes the series' future blocks from that date; returns how many | S6 |
| `mark_arrived(p_booking)` → timestamptz | 1+ | today's confirmed booking; idempotent (first time kept). Errors `is_no_show`, `not_confirmed`, `not_today` | C1–C5 |
| `undo_arrived(p_booking)`, `undo_no_show(p_booking)` | 1+ | undo; no-show undo within `club090.no_show_undo_hours` (24): `too_late_to_undo`, `not_no_show` | C3, C4 |
| `desk_marks(p_club, p_from, p_to)` | 1+ | `{booking_id, arrived_at, no_show_at, no_show_undo_until}` for bookings with a mark (≤ 8 days) | (portal) |
| `desk_day_version(p_club, p_from, p_to)` → text | 1+ | a fingerprint (md5) of the range's bookings, holds, blocks, marks and the latest money entry. Poll every few seconds while visible; re-read only when it changes. A hint: keep the periodic re-read | R1, R2 |

`club_find_bookings` (0142) now pages: `(p_club, p_search, p_limit 30 ≤ 100, p_offset 0, p_from date, p_to date)`, every row
carrying `total_matches`; show "x–y of total" and page on. Errors added: `bad_range`, `bad_offset` (`test.sh` F6–F9).
