# Reception workflow, daily money and the owner's dashboard (campaign §12–§14; prototype)

**Status:** design + prototype (`supabase/prototypes/reception_money/`, on top of the roles prototype).
- Results: `test.sh` gives **51/51**, the races 4/4, and the control `nolock` is caught.
- It implements the **recommended** RM1–RM10 so they can be tried. **None is approved; RM0 comes first:** will the pilot club record payments in MatchSlot at all?
- Nothing is in a migration or a candidate.

## §12 Reception workflow: what exists, what is partial, what is missing

| Workflow | State | Where / what is missing | Priority |
|---|---|---|---|
| View today's schedule | **Complete and tested** | `/staff/[slug]` day grid and week; `desk_bookings` (M1) | — |
| Create a walk-in | **Complete; one defect** | `staff_book`. The lost-answer duplicate is fixed by #325 | **P1** (#325) |
| Search an existing booking | **Partial** | the week view and the search panel exist (I-2b); there is no search by phone | P2 |
| Register a customer with only necessary data | **Complete** | name required, phone optional (`staff_book`); no customer database (deliberately: no CRM) | — |
| Move a booking | **Complete and tested** | `move_booking_priced` with what the desk saw (stale-safe) | — |
| Cancel a booking | **Complete and tested** | `club_cancel_booking(club_caused)` (M1) | — |
| Record payment at the club | **Missing** | prototype: `record_reception_payment` (partial payments, no overpayment, retried taps, cash drawer) | P1 if RM0 = yes |
| Identify unpaid bookings | **Partial** | `desk_payment_states` shows online-paid vs at the club; "paid at the desk" needs the ledger | P1 if RM0 = yes |
| Identify online-paid bookings | **Complete** | `desk_payment_states` | — |
| See price and fees | **Complete** | the booking sheet shows the price; MatchSlot's fee is never collected at the desk | — |
| Court availability | **Complete** | the grid; #327 for the public side | — |
| Temporary closures | **Complete** | `staff_block`, `close_club`; block removal becomes an RPC (D6) | — |
| Daily reception activity | **Missing** | prototype: `club_period_report` + cash drawer close (RM9); dashboard below | P1 if RM0 = yes |

## §13 Daily financial reporting

**Five dates, never mixed.** Each figure is counted on exactly one of them, in the club's **local** day (Asia/Beirut). Each local day is converted once to a UTC interval `[local midnight, next local midnight)`.

| Date | Figures counted on it |
|---|---|
| Booked on (`bookings.created_at`) | bookings made |
| Played on (`bookings.start_at`) | played, completed, no-shows, cancelled, **court revenue**, still unpaid |
| Received on (`club_ledger.recorded_at`, `payments.paid_at`) | cash, card/transfer/other, online, MatchSlot fee |
| Refunded on (`club_ledger` refund, `payments.refunded_at`) | refunds at the club, online refunds |
| Settled on (`club_payouts.paid_at`) | payouts to the club |

**Worked example** (`test.sql` F15–F15e; synthetic). Booked **Monday** 09:00; $20 cash received **Tuesday** 13:00; MatchSlot payout $50 on **Thursday**; played **Friday** 18:00.
- Monday: 1 booked, $0 received, $0 revenue. A future booking is not money.
- Tuesday: $20 cash received, $0 revenue.
- Thursday: $50 settlement, $0 revenue.
- Friday: 1 played, $20 revenue, $0 received, $0 outstanding.
- The week in one call has each amount once, on its own day.

**A refund after settlement** appears on the day it is handed back, and the earlier payout stays on its own day (F9c, F15c). Nothing is restated.

**Money model** (prototype, recommended RM answers):
- **Integer cents** (`bigint`) everywhere. Prices convert once (`round(price × 100)`, half away from zero; F17b). Three payments of 10 cents are exactly 30 (F17). Every money column of the report is `bigint` (F17c).
- **Append-only ledger.** Payment, void, refund, waiver, adjustment and price change are each a new row. UPDATE and DELETE are refused for every role (F7d, F7e); a void sits beside the entry it voids (F6d).
- **What a booking owes at the club** has **one** definition, `booking_money`, used by the desk and the report:
  - the court price, unless it was paid online;
  - cancellations: club-caused or before the enforced cutoff owe nothing; a player's late cancellation and a no-show stay owed (RM6, RM7);
  - a move after payment changes what is owed (RM10).

| §13 test | Result |
|---|---|
| Cash recorded twice (same tap) | one entry, `replayed` (F1, F1b) |
| Cash recorded twice (new tap) | `more_than_owed` (F2, F2b) |
| Two staff at once | one recorded, the other `more_than_owed` (conc M1); **without the booking lock both are recorded** (control `nolock`) |
| Online payment racing cash | cash refused while pending or once paid online; the booking ends paid online with no club entry (M2, M2b) |
| Partial payment | $5 card + $15 cash by two receptionists (F3, F3b) |
| Refund after settlement | on its own day (F9c, F15c) |
| Cancelled unpaid | nothing owed (F8) |
| No-show | stays owed; the owner can waive with a reason (F11–F11c) |
| Price changed later | +$10 owed / −$5 refund due (F12, F12b) |
| Manual correction | owner only, reason required; receptionists refused (F7, F7b); own void within 24 h only (F6–F6f) |
| Staff role revoked | the next call is refused (F13) |
| Cross-club report | refused; receptionist refused; manager: today and yesterday only (F14–F14d) |
| Local day boundary | 23:59:59 Beirut on Saturday, 00:00:00 on Sunday (F16) |
| Rounding and precision | F17–F17c |
| Cash drawer | a difference needs a note; it is kept with the expected and counted totals; cash without an open drawer is refused (F18–F18c) |

**Decisions needed (Paul).** These are proposals with fixtures; the policy is not final.

| Decision | Recommended | Why it matters |
|---|---|---|
| RM0 | ask the pilot club | if they keep their own till, none of this is needed for launch |
| RM1–RM10 | as in the 6 Dec list (USD only, partial payments, no overpayment, own void within 24 h, owner refunds) | tested here as written |
| Revenue on a no-show | counted as revenue, and stays owed | some clubs would rather not count it until paid |
| Online court money (`court_and_fee`) | today simulated, so `collected = false` and not shown as received | real only after Whish (§17) |
| Platform fee when the player pays the club directly | **not collected** today (fee_only collects it online; desk bookings carry none) | §15 options |

## §14 Owner's dashboard (prototype page, synthetic data)

`docs/club/finance-dashboard/index.html`. Screenshots: `desktop.png` (1280 px), `tablet.png` (820 px), `mobile.png` (390 px). The data is the prototype's own report (`sample-report.json`).

**Three groups that are never added together:**
1. **Money received:** cash, card/other, online, refunds handed back, net.
2. **Courts played:** played, no-shows, cancelled, court revenue.
3. **Still owed and adjustments:** unpaid for those days, owner corrections, MatchSlot fees, payouts to the club.

**Supporting elements:**
- A fixed note: *"Bookings for later days are not money."*
- Day by day: a table on wide screens; one card per active day on phones (no sideways scrolling).
- Download CSV of the same rows.

**It works without online payments.** The online lines simply read $0.

**Access:**
- Owners: any range up to 93 days.
- Managers: today and yesterday.
- Receptionists: none (the drawer close is theirs).

**Not done:** the Next.js page wired to a deployed function. That needs RM0 and the ledger migration first.

## WS27 (9 Dec): the dashboard's pure logic (separate draft branch `club/reception-reporting`; not in 0.8.0)

`src/lib/club/financeReport.ts` (22 tests): strict parsing of `club_period_report` rows, the three groups kept apart,
integer-cent formatting, the CSV and the §14 role ranges. Still not wired: that needs RM0 and the ledger migration.

**Integer cents end to end:**
- Every field must be a safe integer. Only owner adjustments may be negative.
- Days must be real, unique and ascending.
- Anything else is refused, never coerced.

**CSV:**
- One line per day, CRLF.
- Plain decimals, so spreadsheets read numbers.
- Every cell is checked to be a day, an integer or a decimal, so no cell can be read as a formula.

**Access (same rule as the database's F14–F14d):**
- Owners: up to 93 days, ending no later than today.
- Managers: today and yesterday.
- Receptionists: none.
