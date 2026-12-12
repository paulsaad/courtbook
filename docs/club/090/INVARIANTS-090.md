# MatchSlot 0.9.0 — booking and money invariants (Campaign IV, WS9 and WS10)

**Scope.** Each invariant is listed with the database object that enforces it and the suites that break it on
purpose.
- **Enforced by:** C constraint or index · T trigger · F function guard (SECURITY DEFINER, the only write path).
  Tables clients cannot write: `club_ledger`, `cash_sessions`, `booking_notes`, `customer_removal_requests` have no
  client grant (checked by access_matrix.sh).
- **Read from:** `club090` built at `club/090-campaign4`.
- **Client-only:** a rule that only a page or app checks is marked **CLIENT-ONLY**. There are two, both by design
  (see the end).

## Bookings (WS9)

| # | Invariant | Enforced by | Broken on purpose in |
|---|---|---|---|
| B1 | No two live bookings of a court overlap | C `no_double_booking_court` (gist exclusion on court + period, confirmed/pending) | races/booking_races.sh, club090/contention.sh (C1–C3, `CONTROL=noexcl`), matrix_races X7–X9, sustained I1 |
| B2 | No two live bookings of a coach overlap | C `no_double_booking_coach` | races/booking_races.sh (coach paths); not exercised by 0.9.0 (coaches out of scope) |
| B3 | start < end; a court XOR a coach; a player OR a guest name | C `bookings_check`, `_check1`, `_check2` | adversarial_inputs.sh |
| B4 | Nothing booked over a block, and no block over a booking | T `reject_booking_over_block`; F `staff_block` | races/booking_races.sh, m1/no_reopen.sh, matrix_races X8 |
| B5 | Only on an active court of an approved, published club | T `bookings_need_active_court`, `bookings_need_approved_club`; F `club_not_found` | races/court_deactivation_race.sh, onboarding.sh, matrix_races X10 |
| B6 | On the club's grid, within its length limits, inside opening hours, not in the past | T `bookings_validate_slot`; F `not_on_grid`, `outside_opening_hours`, `slot_in_past` | run.sh, blocks.sh, desk.sh, hours_races.sh |
| B7 | A player books inside the window (14 days) and under the upcoming-bookings limit | F `beyond_booking_window`, `too_many_upcoming` (reserve path) | run.sh, races/idempotency_limits.sh, sustained |
| B8 | The price charged is the price quoted | F `reserve_quoted` / `price_changed` | price/price.sh, sustained, adversarial_inputs.sh |
| B9 | A desk change was made on the state the desk saw | F `booking_changed_elsewhere` (seen court/start/end) | staff_moves, races/booking_races.sh |
| B10 | Narrowing hours or closing a day never strands a booking silently | F `bookings_outside_new_hours` (the acknowledgment must equal the count) | desk.sh, hours_races.sh (H-A/H-B), sustained `config` |
| B11 | A cancellation decides once whether the customer owes; the cut-off used is the one recorded at booking | T `booking_cancel_decision`, `bookings_record_cutoff`; C `bookings_cutoff_range` | cancel_cause.sh, conservation.sh |
| B12 | Check-in only for a confirmed booking of today | F `not_confirmed`, `not_today`, `is_no_show` | desk.sh, matrix_races X5 |
| B13 | A move or reschedule lands on a free, valid slot, and the old slot is freed in the same transaction | F `move_booking_priced`, `accept_reschedule` (slot_taken, price_changed, booking_changed) | reschedule.sh R7–R11, matrix_races X6–X7 |
| B14 | Shortening never shrinks below what was collected | F `collected_exceeds_new_price`, `paid_length_change` | shorten.sh, reception.sh |
| B15 | A closing or closed account writes nothing new | T `block_new_activity_after_deletion_request`, `refuse_writes_by_closed_account` | m2/deletion.sh, races/closed_account_booking.sh |
| B16 | A removed customer's booking takes no new note and no free-text money reason | F `customer_removed` (notes); T `club_ledger_reason_after_removal` | privacy.sh, privacy_races W5, W7 |
| B17 | A staff write needs the role at commit time | F `club_member_can` (membership `FOR SHARE`) | perm_races.sh, privacy_races W1–W3, sustained `roles` |

## Money (WS10)

| # | Invariant | Enforced by | Broken on purpose in |
|---|---|---|---|
| M1 | The ledger is append-only. The one exception: a free-text reason may become `[removed on request]` under the privacy flag | T `club_ledger_immutable` | audit.sh, privacy.sh (L1–L3, `noflag`, `wide`), sustained I7, dfx090 G3b |
| M2 | One answer per request id (replay returns the first); a different body under the same id is refused | C `UNIQUE (club_id, request_id)`; F `request_conflict` | payment_idem.sh, money_races R1/R4/R5 |
| M3 | A desk payment is taken on the amount the screen showed | F `seen_required`, `payment_changed_elsewhere` (under the booking lock) | conservation.sh, matrix_races X1–X2, X4 (`CONTROL=nolock` collects twice) |
| M4 | Never more taken than owed; never more refunded than due; no waiver above what is owed | F `more_than_owed`, `more_than_refund_due`; waiver check | payment_idem.sh, matrix_races X3, money_races |
| M5 | An online-paid booking takes no desk payment | F `paid_online` | money_races, payment_idem.sh |
| M6 | A payment is voided at most once; not after its refund; not after 24 h or a closed drawer without the owner | C `one_void_per_entry` (partial unique); F `already_voided`, `refunded_ask_owner`, `too_late_ask_owner`, `session_closed_ask_owner` | money_races R5, matrix_races X3b, X11 |
| M7 | Cash goes into the member's own open drawer, and only one drawer is open per member | C `one_open_session`; F `no_open_session`, `session_already_open` | money_races R2, matrix_races X12 |
| M8 | A closed drawer's expected amount = float + net cash; it closes only with a count, and with a note when they differ | C `cash_sessions_check`; F `close_cash_session` | money_races S3, sustained I5 |
| M9 | A cash refund names the drawer it leaves; a card refund names none | F `session_required`, `bad_session`, `refund_outside_drawers` | money_races S3 |
| M10 | One balance per booking: outstanding = max(due − kept − waived − adjusted, 0); never owed and owed back at once | F `booking_money` (single definition) | conservation.sh (40 checks), sustained I2–I4 (`CONTROL=money`) |
| M11 | Reports and totals equal the ledger | F `club_period_report`, `club_period_totals` read `booking_money` | sustained I6, finance_report.sh, WS13 reconciliation (independent) |
| M12 | Money is read only within the visibility rule: owner any day; manager and receptionist the last 93 club days | F `club_money_day_visible` (one rule) | money_visibility.sh, access_matrix.sh |
| M13 | USD only; methods cash or card; kinds from the list | C `club_ledger_currency_check`, `_method_check`, `_kind_check` | money_races R6 |
| M14 | Removing a customer never changes an amount | F `booking_privacy_erase` changes reasons only; M1 | privacy.sh R1–R3, F1–F5 |
| M15 | Payouts are off | F `payouts_disabled` | (pilot decision) |

## Client-only rules (by design)

**C1 — the removal's identity confirmation.** "I checked who is asking" is a checkbox on the website. The database
cannot check identity; it requires explicit booking ids and a reason code instead, and the human check is the
control. Recorded as P-4 in the privacy package.

**C2 — field hints ("no customer names").** These are warnings only. The enforced part is B16 and the redaction path.

No other rule above is enforced only in a client.

## Gaps found while building this register

- **G-1. `one_void_per_entry` and `one_open_session` were never broken by name.** Both are now exercised
  concurrently: matrix_races X11 and X12. The function guards answer first, and the indexes stand behind them.
- **G-2. Admins can hard-delete bookings directly** (the "bookings: staff delete" policy). This is gated by
  `admin_club_changes_allowed()`, which is off unless the `club090.admin_club_changes` setting is `allowed`. A
  booking with ledger rows cannot be deleted (foreign key). No change proposed; noted for WS27.
