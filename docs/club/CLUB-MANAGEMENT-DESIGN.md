# MatchSlot club management: refined design for the pilot (E1–E8), 6 Dec

**Design only. Nothing is implemented. Separate from 0.7.0, which stays frozen. Every commercial requirement here is
subject to Paul's approval.** Audit and first proposal: `CLUB-MANAGEMENT-PROPOSAL.md`.

## 0. Scope

Recommended pilot scope: **E1–E8**. In order:
- payment options per club;
- recording at reception;
- corrections;
- refunds;
- outstanding amounts;
- reports;
- desk freshness;
- audit.

Added by this revision:
- USD and LBP, configurable, with separate accounting;
- correction permissions and immutable audit records;
- accounting for cancellation, no-show, price change, partial payment and refund;
- a simple end-of-day cash reconciliation;
- daily, weekly, monthly and custom-range reports;
- prompt, privacy-safe synchronization.

**Not in scope:** online payment per club, settlement tracking, fee statements, analytics (A1–A7 in the proposal).

## 1. Money rules (enforced in the database)

| Rule | How |
|---|---|
| **Amounts in one currency are never added to amounts in another** | Every money row has `currency in ('USD','LBP')`. Every total is grouped by currency. No column or function converts |
| **USD and LBP per club** | Club setting `currencies` (USD, LBP or both) and `price_currency` (the currency the club prices courts in). A payment may be recorded in any currency the club accepts |
| **Precision** | USD in cents (`numeric(12,2)`, > 0). LBP in whole pounds (`numeric(14,0)`, > 0). Checked per row |
| **Booking value** | Price snapshot at confirmation (exists: `price_usd` + `currency`). Generalised to `price_amount` + `price_currency` |
| **Immutability** | Ledger rows have no UPDATE or DELETE grant for any role, enforced by a trigger as well. A correction is a new row |
| **One write per intent** | `idempotency_key uuid unique`. A retry, double tap or second desk sending the same intent writes once and gets the same answer |
| **No lost update between desks** | Every recording sends the outstanding amount the desk saw. If it changed meanwhile, the database refuses (`balance_changed`) and the sheet re-reads |
| **Three dates** | `service_date` (the booking's local day), `business_date` (the local day the money moved, from `received_at` in the club's time zone), and later `settlement_date` (A2). Reports name the date they group by |

## 2. Data (sketch)

**`clubs` gains:**
- `accepts_reception bool default true`;
- `accepts_online bool default false` (enabled only with a live provider);
- `currencies text[] default '{USD}'`;
- `price_currency text default 'USD'`;
- `void_window interval default '24 hours'`.

**`reception_entries`** (append-only):

| column | meaning |
|---|---|
| `id uuid` | |
| `club_id`, `booking_id` | the booking it belongs to (always one) |
| `kind` | `payment`, `refund`, `void`, `adjustment` |
| `method` | `cash`, `card` (`payment` and `refund`); null for `void` and `adjustment` |
| `amount numeric`, `currency` | always > 0; the kind gives the sign |
| `received_at timestamptz`, `business_date date` | when the money moved; the club's local day |
| `voids uuid` | for `void`: the entry it cancels (once only; a void cannot be voided) |
| `reason text` | required for `void`, `refund` and `adjustment` (short code + optional note) |
| `recorded_by uuid`, `recorded_at` | who and when; never shown to players |
| `idempotency_key uuid unique` | |
| `cash_session_id` | the drawer it went through (cash only; §6) |

**`booking_charges`** (append-only) is the value the club expects for a booking, as events:
- `charge` at confirmation;
- `reprice` on a price change (a delta, with old and new value);
- `waive` when the club drops what is owed (with a reason).

Outstanding = charges − payments + refunds, per currency. Voided entries are excluded.

**`cash_sessions`** holds one row per drawer per business day:
- open: who, when, opening float per currency;
- close: counted per currency, expected per currency, difference, note, who, when;
- a closed session never reopens; a correction is a new session-level adjustment entry.

Row-level security: no client table access. Staff use functions only, and only for their own club (`is_staff_of`).

## 3. Functions (the only writers)

| Function | Who | Refusals |
|---|---|---|
| `record_reception_payment(booking, amount, currency, method, received_at, expected_outstanding, key)` | club staff | not staff; currency not accepted; amount ≤ 0 or wrong precision; more than outstanding in that currency; `balance_changed`; booking of another club; method card while the club takes no card (setting) |
| `record_reception_refund(booking, amount, currency, method, reason, key)` | staff, owner | more than collected in that currency (net of earlier refunds) |
| `void_reception_entry(entry, reason, key)` | the recorder within the club's window (default 24 h); afterwards the club owner; MatchSlot admin always | already voided; a void; an entry in a **closed** cash session (then only an owner adjustment in the current session) |
| `waive_outstanding(booking, currency, reason, key)` | owner | nothing outstanding |
| `open_cash_session` / `close_cash_session(counted per currency, note)` | staff / owner | one open session per drawer; closing twice |
| `club_report(club, from, to, group_by)` | staff (summary), owner (full) | range over 366 days; another club |

Every function writes its audit row in the same transaction (§7). Lock order (no waits across desks):
1. the booking row, `FOR UPDATE NOWAIT`, answering `busy` (retry) if another desk is recording on that booking;
2. then the club's open cash session.

## 4. Lifecycle accounting (what each booking event does to the money)

| Event | Charges | Collected | Outstanding | Report effect |
|---|---|---|---|---|
| Confirmed (desk or app) | `charge` = price snapshot | — | = price | value on the service date |
| Price change by a move (0091 rule) | `reprice` (delta, old→new) | unchanged | follows | value change dated the change; old and new shown |
| Partial payment | — | + amount | − amount | collected on the business date; outstanding remains |
| Full payment | — | + amount | 0 | |
| Overpayment | refused | — | — | the desk records exactly what is owed; no credit balances in the pilot |
| **Cancelled by the player, before the cutoff** | `waive` of the charge (automatic, reason `cancelled_in_time`) | unchanged | 0; anything already paid becomes **refund due** | listed under "refunds due" until refunded |
| **Cancelled by the player, after the cutoff** | stays (club policy; the existing cancellation rule decides) | unchanged | as before | shown as "late cancellation, owed" |
| **Cancelled by the club** | `waive` (reason `club_cancelled`) | unchanged | 0; paid → refund due | |
| **No-show** (`mark_no_show`) | stays by default (club may `waive`) | unchanged | as before | counted in no-shows; owed stays visible |
| Refund | — | − amount (as a refund row, method and reason) | unchanged (waived bookings: refund due falls) | refunds by business date |
| Void of a payment | — | the payment no longer counts | rises again | shown with the reason in the audit list |
| Booking moved to another day | charge keeps its row; service date follows the booking | — | — | value appears on the new service date; payments keep their business date |

**Refund due** is a computed figure, never a stored state:
- for a waived booking, collected − refunded;
- otherwise, collected − value, where positive.

## 5. Reports

All reports use the club's time zone and are computed only from ledger rows, so anyone can recompute them.

| Report | Groups by | Contents (per currency, never summed across) |
|---|---|---|
| **Day** | business date (money) and service date (bookings), both shown | bookings and their value; collected by method (cash, card); refunds by method; voids (count and amount); outstanding at end of day; no-shows; refunds due; cash expected for the drawer |
| **Week** (Mon–Sun) and **Month** | the same, one line per day plus totals | |
| **Custom range** (≤ 366 days) | the same | |
| **Outstanding list** | service date | every booking with something owed, oldest first: court, time, amount, currency, player's first name (no phone) |
| **Audit list** | recorded time | every entry with who recorded and voided it, and why |

**Who sees what (decision 3):**
- staff: the day report and the outstanding list;
- the club owner: everything;
- MatchSlot admin: everything, read only.

**Export:** CSV for any report. Amounts are the ledger's numbers, never formatted conversions.

## 6. End-of-day cash reconciliation (simple)

1. **Open** at the start of the day: the opening float per currency (it may be 0).
2. During the day, cash payments and cash refunds attach to the open session automatically.
3. **Close:**
   - the desk enters the counted cash per currency;
   - expected = float + cash in − cash out;
   - the difference is recorded with a required note when it is not 0;
   - the session is then closed for good.
4. A correction after closing never edits the session. The owner records an adjustment in the next session, which references the closed one.
5. Card at reception is reported per day for the club to compare with its card terminal's own end-of-day slip. MatchSlot does not import terminal data in the pilot.

## 7. Correction permissions and audit

| Who | May |
|---|---|
| Staff | record payments; record refunds up to what was collected; void **their own** entries within the club's window (default 24 h) while the session is open |
| Club owner | everything staff may; void any entry of the club; waive; adjust after a session is closed; change the club's currencies and window |
| MatchSlot admin | read everything; void only with a reason, recorded as admin |
| Player | sees on their booking: value, paid, outstanding. Never staff names, payment references or other players |

Every write adds one row to `club_audit`:
- who, role, when, function, the entry or booking;
- before/after values for settings;
- reason, idempotency key.

`club_audit` has no update or delete for any role, and no client reads it directly. Owners and admins see it through the audit report.

## 7a. Ownership
The pilot needs a "club owner" role distinct from staff. Today only staff and admin exist, so this is a small separate
change: `club_staff.role in ('staff','owner')`, set by an admin.

## 8. Prompt, privacy-safe synchronization

| Who | How they learn about a change | What the message carries |
|---|---|---|
| Receptionists (website) | Realtime on a club channel: a change to a booking or a ledger row of **their club** invalidates the calendar day and the open sheet; then the authoritative re-read. Poll every 60 s while visible stays as the fallback | Nothing trusted: an invalidation only. Realtime row-level security allows the club's staff only |
| Players (Android, iOS, website) | Their own booking screens re-read on focus (apps: 30 s staleness, as today) and on their own notices (existing Realtime/polling) | Players never receive another player's booking. Free-time views use `public_occupancy` (no identity), refreshed on focus |
| Two desks at once | Booking safety is unchanged (exclusion constraint, F1, R1). Payments: the idempotency key, `expected_outstanding`, and `busy` on a row another desk is writing | — |

**Target:** a booking made anywhere appears on every open desk within ~2 s with Realtime, ≤ 60 s without.

## 9. Tests required before any pilot use

- **Concurrency:** two desks record on one booking at once: one is written, the other gets `balance_changed` or `busy`, never both written. Retries with the same key write once. A void racing a payment.
- **Currency:** USD and LBP never summed. Wrong precision is refused. A currency the club does not accept is refused.
- **Lifecycle:** every row of the §4 table, including a move that reprices, partial then full payment, cancellation before and after the cutoff with money already paid, no-show then waive.
- **Permissions:**
  - staff voiding another person's entry, or after the window: refused;
  - after close: refused;
  - owner and admin paths;
  - players cannot read ledger or audit rows.
- **Reports:** totals recomputed directly from ledger rows equal the report function's output; month = sum of days; a custom range across a month boundary; time-zone edges at local midnight.
- **Reconciliation:** expected = float + cash in − cash out per currency; the difference requires a note; a closed session is immutable.
- **Synchronization:** the desk invalidation reaches only that club's staff; a player's channel carries no other player's data.
- **Negative controls** for each class (the rule removed must fail the test), as for booking safety.

## 10. Reception-money decisions for Paul (consolidated, 6 Dec, late night; Main's recommendation first)

**This list is authoritative.** It replaces the earlier six questions. The permission matrix in
`PERMISSIONS-PLAN.md` (approved in principle) decides **who** may do each thing. Where it differs from §7 above
(refunds and waivers by the owner only), the matrix wins. Report visibility (old question 3) is settled by the matrix,
rows 14–18.

| # | Decision | Recommended | Alternatives |
|---|---|---|---|
| RM0 | Will the pilot clubs record reception payments in MatchSlot at all? | **Ask the pilot club first.** If they keep their own till and only want bookings, C2 is not needed for launch (plan §8). If they want MatchSlot to show "paid / owed", C2 is needed | — |
| RM1 | Currencies | **USD only for the pilot.** LBP added per club later, once RM2 is decided | USD and LBP from day one (needs RM2 now) |
| RM2 | A booking priced in one currency, paid in the other | **Not allowed in the pilot:** a booking is paid in its own price currency. **Found while consolidating:** the design never converts, so an LBP payment could not reduce a USD amount owed | **B.** A daily rate set by the owner (manager too, if Paul wants), applied by the desk. The desk cannot type a rate. Each payment stores the LBP amount, the rate and the USD credited. Cash is still counted per currency |
| RM3 | Partial and split payments | **Allowed.** Any amount up to what is owed; several payments per booking | Full payment only |
| RM4 | Overpayment | **Refused.** The desk records exactly what is owed; change is handed back outside the ledger. No credit balances | A credit balance per player (a new concept: balances, expiry, refunds of credit) |
| RM5 | Correcting a mistake (void) | **The person who recorded it, within 24 h and while their cash drawer is open.** Any other case: the owner records an adjustment | A different window per club (the owner sets it) |
| RM6 | Money when a booking is cancelled | **Player before the cutoff:** nothing owed; anything paid becomes "refund due". **Player after the cutoff:** stays owed. **Club cancels:** nothing owed; paid becomes "refund due" | Late cancellations waived automatically |
| RM7 | No-show | **Stays owed.** The owner may waive it | Waived automatically |
| RM8 | Paying a refund at reception | **Owner only, as in the approved matrix.** Until the owner records it, the booking appears under "refunds due" | **B.** The owner approves in the app; the desk then hands back the cash and records it against that approval |
| RM9 | Cash drawer difference at closing | **A note is required whenever counted ≠ expected.** The session closes for good. The owner sees every difference in the day report; a correction is an owner adjustment in the next session | A tolerance (for example $1) without a note |
| RM10 | Price change after payment (a move to a dearer or cheaper slot) | **Recorded as a price change.** Dearer: the extra becomes owed. Cheaper: the difference becomes "refund due" (then RM8) | Moves after payment refused |

**Practical examples (USD; court $20 an hour; cancellation cutoff 24 h):**
- **RM2:** Rami's booking is $20 and he offers LBP.
  - Recommended: the desk takes dollars only.
  - With B: the owner set 89,500 LBP per $ this morning, so the desk records 1,790,000 LBP. The booking shows
    $20 paid; the drawer expects 1,790,000 LBP.
- **RM3:** four friends split a $40 two-hour booking. The desk records four $10 cash payments; the booking shows
  $40 paid, $0 owed. If only three pay, $10 stays on the "not yet paid" list.
- **RM4:** Rami owes $20 and hands over $50. The desk records $20 and gives back $30 in change. Typing $50 is refused.
- **RM5:** Lina, the receptionist, recorded $20 as card but it was cash.
  - Within 24 h, with her drawer open: she voids her own entry with a reason and records it again as cash.
  - The next morning, or for Maya's entry: Lina cannot; the owner records an adjustment.
  - Both stay in the audit list.
- **RM6:** Karim paid $20 at the desk on Monday for Saturday.
  - He cancels on Wednesday (before the cutoff): he owes nothing, and $20 shows as "refund due".
  - He cancels Saturday morning (after the cutoff): $20 stays owed. If he had paid, nothing is refunded.
  - The club closes a court for repairs: nothing owed; any $20 paid becomes "refund due".
- **RM7:** a booking at 19:00, unpaid, nobody comes. The desk marks a no-show; $20 stays on the "not yet paid" list
  until paid or until the owner waives it.
- **RM8:** Karim comes to the desk on Thursday asking for his $20.
  - Recommended: Lina sees "refund due $20" but cannot pay it out. The owner records the refund (method and
    reason) when it is handed over.
  - With B: the owner taps "approve refund" from home; Lina hands over $20 and records it against the approval.
- **RM9:** the drawer opened with $50 float; cash in $340; the owner paid a $20 refund from it. Expected $370, counted $365. Lina must
  write a note (for example, "gave $5 too much change") before closing. The owner sees "−$5, note" in the day report.
- **RM10:** Rami paid $20 for 18:00, then moves to the 20:00 peak slot at $30: $10 becomes owed. Moving instead to a
  $15 morning slot: $5 becomes "refund due".

**Main's recommendation in one line:** confirm RM0 with the pilot club first. If they record payments, approve RM1–RM10
as recommended. That is the smallest money model that is still safe: one currency, no conversions, no balances,
refunds only by the owner, every correction audited.
