# MatchSlot club management: audit and focused proposal (6 Dec; separate commercial-readiness workstream)

**Not part of 0.7.0, which stays frozen.** Nothing here is implemented. It is a proposal for Paul's decision; each part
would be its own reviewed change with its own tests.

Goal (Paul, 6 Dec): make MatchSlot indispensable to clubs through reliability, ease of operation and business value.
The pilot may run without online payments. Eventually each club chooses online payment, payment at reception, or both.

## 1. Principles (apply to every part below)

1. **Money states are never merged.** "Booked" (the value of a reservation), "collected" (money received), "settled"
   (money that reached the club's own account) and "fee" (MatchSlot's share) are different facts with different
   dates. In particular, **a successful electronic payment is not money in the club's bank account**: it is
   "collected electronically, awaiting settlement" until a settlement is recorded.
2. **Append-only records.** A payment entry is never edited or deleted. A mistake is corrected by a void entry that
   references it, with who, when and why. Totals are computed from entries, never stored as editable numbers.
3. **Currencies are kept separate.** Every amount carries its currency. Totals are per currency. No automatic exchange
   rate anywhere; where a club wants one amount counted against another currency, a person enters the rate and it is
   recorded with the entry.
4. **Three dates, never confused:** the **booking date** (when the court is used, in the club's time zone), the
   **payment date** (when money was received), the **settlement date** (when it reached the club). Reports say which
   date they group by.
5. **The database enforces it.** As with booking safety (the exclusion constraint), the rules above are constraints and
   functions, not screen checks: amounts > 0, a known currency, one entry per idempotency key, voids only of existing
   unvoided entries, staff only for their own club.

## 2. Audit: what exists today, against the requirements

| Requirement | State | Where |
|---|---|---|
| Club chooses online / reception / both | **Partial**: one mode per club, `simulated`, `at_desk` or `fee_online` (Model 2: fee online, court at desk). No "both", no "full price online" | `clubs.payment_mode`, `set_club_payment_mode` (0105) |
| **Booking value** | **Exists**: price snapshot at confirmation, with currency | `bookings.price_usd`, `bookings.currency` (default USD), 0091 (price follows a move) |
| Staff record **cash** and **card** at reception against a reservation | **Missing.** The desk can book, move, cancel and mark no-show; it cannot record that a player paid | DayCalendar (no payment action) |
| **Amount actually collected** | **Online only**: `payments` rows with `collected` (and simulated ones kept apart) | 0060, 0105 |
| **Cash collected** / **card at reception** | **Missing** | — |
| **Online payments** | **Exists (engine), off**: attempts, server-side truth, reconciliation, owed-back fees; simulated provider; Whish adapter not written | 0105–0110, 0114, 0118; `WHISH-READINESS.md` |
| **Outstanding customer payments** | **Missing** (no reception record to subtract) | — |
| **Refunds** | **Online only**: refunds due and recorded refunds (manual, exact amount, once); none at reception | 0061, 0105, `/admin/payments` |
| **Amounts settled to the club** | **Partial**: admin records a payout to a club (amount, date, method, reference) | `club_payouts` (0061) |
| **Amounts awaiting settlement** | **Partial**: "club share − paid out" as an all-time balance; not per payment, not tied to the provider's own settlement | `club_balances` |
| **MatchSlot fees** | **Exists** for online payments | `payments.fee_usd`, `fee_charges` |
| Electronic success ≠ in the club's bank | **Not modelled**: `paid` + `collected` is the last state; nothing records the provider paying MatchSlot, separately from MatchSlot paying the club | — |
| Currencies separate | **Partial**: columns exist; totals and screens assume USD (`*_usd` names) | 0105, `PaymentsDashboard` |
| Booking vs payment vs settlement dates | **Partial**: monthly summary groups online payments by **payment** date only | `payments_summary` |
| Daily report for the club owner | **Missing** (monthly online-only summary and CSV) | `/staff/<club>/payments`, `/api/payments.csv` |

**Summary:** the online money path is designed with care (and stays off). What a pilot club needs every day,
**recording what was paid at reception and seeing what is still owed**, does not exist yet.

## 3. Audit: staff calendar with several receptionists and players on Android, iOS and the website

| Situation | Today | Safe? | Gap |
|---|---|---|---|
| Two receptionists book the same court and time | The database exclusion constraint lets one win; the other is told the slot was taken | **Yes** (database) | none |
| A player (any platform) books while a receptionist looks at an older calendar | Same: the database refuses the second; the desk is told | **Yes** | The desk screen can show the slot free for up to **60 s** (poll interval) |
| Two receptionists move the same booking | F1: a move carries the position the sheet showed; the database refuses `booking_changed_elsewhere` and the calendar says what changed | **Yes** | none |
| A desk action whose answer is lost (network) | R1: the calendar re-reads and never says "saved" without proof | **Yes** | none |
| Cancelled or no-show elsewhere while a sheet is open | Refused as `not_confirmed`; explained | **Yes** | none |
| Freshness of the desk screen | Poll every 60 s; re-read on return to the tab and after every action | Correct, can be stale | **No Realtime**: a booking made in the app appears up to 60 s later |
| Players' apps (Android, iOS) | TanStack Query: stale after 30 s, refetched on focus and reconnect; activity every 60 s | Correct, can be stale | Booking attempts are always checked by the database |
| Website (players) | Fresh on each page load and action | Correct | none |
| Recording a payment twice from two desks (future) | n/a | — | **Needs** an idempotency key per recording and a check of the expected balance (proposal E2) |

**Conclusion:** correctness is protected by the database on every path. The gap is **freshness on the desk screen** and,
once payments are recorded at reception, **double recording**. Both are addressed below without changing any
booking rule.

## 4. Proposal

### 4.1 Essential for a pilot without online payments (one batch, in this order)

| # | What | Detail |
|---|---|---|
| E1 | **Club payment options** | Per club: `accepts_reception` (default on), `accepts_online` (default off; only when a provider is live). Replaces the single mode in the club settings screen; the existing modes map onto it unchanged |
| E2 | **Record a payment at reception** | On the booking sheet: **Record payment**: amount (defaults to what is still owed), method **Cash** or **Card**, currency (the club's: USD, or LBP if the club enables it). One tap per payment; partial payments allowed; more than owed refused. Each recording has an idempotency key (a second tap, a retry or a second desk cannot record it twice) and carries the balance the desk saw (refused if it changed meanwhile: "already recorded at the other desk") |
| E3 | **Correct a mistake** | **Void** an entry (staff who recorded it within 24 h, or the club owner at any time), with a reason. Never edit or delete |
| E4 | **Refund at reception** | A negative entry against the booking: method, amount ≤ collected, reason |
| E5 | **Outstanding** | Per booking: value − collected (same currency). Shown on the booking sheet and in a list "Not yet paid" (past and today's bookings), so a no-show or a forgotten payment is visible |
| E6 | **Daily report** (club's local day) | Per currency: bookings and their value (by **booking date**); cash and card collected at reception (by **payment date**); refunds; outstanding; no-shows. Expected cash in the drawer = cash in − cash refunds. One screen, printable, CSV |
| E7 | **Desk freshness** | Realtime invalidation of the staff calendar on the club's bookings (as the website counts now do), with the 60 s poll kept as the fallback. Reads stay authoritative; the change message carries nothing trusted |
| E8 | **Audit and permissions** | Only the club's staff record; only the owner (or MatchSlot admin) voids past 24 h; every entry shows who and when; players never see staff names |

**Data (sketch):** one append-only table `reception_payments` (club, booking, kind payment / refund / void, amount > 0,
currency, method, received_at, business_date in the club's time zone, recorded_by, idempotency key unique, voids
reference, reason). Row-level security: no client table access; staff use three functions (record, void, report).
Tests in the same style as booking safety: two desks at once, retries, voids of voids refused, currencies never summed
together, a report reproducible from entries alone.

### 4.2 Advanced financial reporting and analytics (after the pilot; each separately)

| # | What |
|---|---|
| A1 | **Online payments per club**, full price or fee only (Whish or another provider), alongside reception |
| A2 | **Settlement tracking**, the three states of electronic money: *collected electronically* → *settled to MatchSlot* (from the provider's settlement report, matched per transaction) → *paid out to the club* (`club_payouts`, linked to the payments it covers). "Awaiting settlement" = collected − settled, per currency |
| A3 | **MatchSlot fees statement** per club and month (zero during the free introductory year, shown as such) |
| A4 | **Cash drawer close**: counted vs expected per currency, the difference recorded with a reason |
| A5 | **Month-end reconciliation**: reception entries, online payments, settlements and payouts tie out; exceptions listed |
| A6 | **Analytics**: occupancy by court and hour, revenue by sport, court and coach, no-show rate, repeat players |
| A7 | **Exchange rates**: a dated rate a person enters, used only where the club asks for a converted view; the entries stay in their own currency |

### 4.3 What this does not change
Booking rules, prices, cancellation rules, the exclusion constraint, the payment engine and the 0.7.0 release.

## 5. Decisions for Paul

1. Approve E1–E8 as the pilot batch (or a subset), as a separate workstream after 0.7.0.
2. Currencies for the pilot: USD only, or USD and LBP (recorded separately, no automatic conversion).
3. Who may void after 24 hours: the club owner only, or also MatchSlot admin.
4. Whether the daily report is staff-visible or owner-only.
