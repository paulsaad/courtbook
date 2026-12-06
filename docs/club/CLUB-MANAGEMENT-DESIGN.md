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

## 10. Decisions for Paul

1. Approve E1–E8 with this design as the pilot batch (after 0.7.0).
2. Currencies: USD only, or USD and LBP for the pilot clubs.
3. Report visibility: staff see the day report and outstanding list; owners see everything (as proposed), or another split.
4. Void window for staff: 24 h (proposed), or another value per club.
5. Cancellation money: confirm "waive before the cutoff; owed after", and "no-show stays owed unless the owner waives".
6. Overpayment: refused in the pilot (proposed), or allowed as a credit, which adds a balance concept.
