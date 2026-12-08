# Reception financial ledger: status and coverage (B5, 8 Dec)

Prototype: `supabase/prototypes/reception_money` (this branch's base, #366). It is a disposable database `proto_club_roles` and **never a
migration**. Whether a club records money in MatchSlot at all is Paul's decision **RM0**, after the club interview.

## Model (as built in the prototype)

- `club_ledger` is append-only. Kinds: `payment`, `void`, `waiver`, `adjustment`, `refund`.
  - Amounts are `bigint` cents.
  - Methods: `cash`, `card`, `transfer`, `other`.
  - Every row carries `recorded_by` (the staff account), `request_id` (a retried tap is the same entry) and `session_id` (the drawer).
  - A void is a new row pointing at the entry it cancels; nothing is updated or deleted.
- `booking_money(booking)` derives due, paid, outstanding and refund due from the booking's price and the ledger. It is never stored twice.
- Drawer sessions: opening float, cash recorded in the session, counted amount, difference, note.
- Daily report on the **club-local** day (Beirut). Booked, played, received, refunded, settled and adjusted are separate columns.

## Coverage of the requested cases

| Case | Test (prototype) | State |
|---|---|---|
| Cash payments | F1, F1b | covered |
| Card payments | F3 | covered |
| Bank transfers | method `transfer` exists; **no test names it** | **to add** (T1 below) |
| Partial payments | F3, F3b | covered |
| Duplicate submissions | F1b (same request = same entry), F2 (second request refused: nothing owed) | covered |
| Concurrent receptionists | `conc.sh` M1 (two desks record the full amount at once: exactly one succeeds); control `nolock` caught | covered |
| Outstanding balances | F0, F3, F10–F12d | covered |
| Voids | F6–F6f, F12e | covered |
| Refunds | F9–F9d, F12b–F12c | covered |
| Owner corrections | F7, F7b, F6f | covered |
| Late cancellation | F10 | covered |
| No-show | F11–F11c | covered |
| Booking moves after payment | F12–F12e (dearer, cheaper, back again; WS7 defects fixed) | covered |
| Daily reconciliation | F15–F15e (five dates), conservation C3 | covered |
| Cash drawer closure | F18–F18c, conservation C4 | covered |
| Club-local midnight | F16 (23:59:59 vs 00:00:00 Beirut) | covered; DST change to add (T2) |
| Exact arithmetic | F17–F17c (integer cents, half away from zero, integer columns) | covered |
| Attribution to an authorised account | every function records `auth.uid()`; F13 (a removed receptionist is refused at the next call), F14–F14d | covered |
| Independent invariant checker | `conservation.sql`: 600 seeded random operations, invariants C1–C7 after every 50 | covered (found two defects on 7 Dec, both fixed) |

**To add before any migration:**
- **T1:** transfer payments: recorded, reported in "card, transfer, other", refundable like card.
- **T2:** the 2027 DST changes in Beirut (the night of 28 March, the night of 31 October): a payment at 23:30 and one at 00:30 land on the right local days.
- **T3:** the conservation run with seeds 1–20, not one seed.
- **T4:** a booking cancelled by the player online after a desk part-payment: the refund due equals what was paid at the desk, nothing more.

The prototype runs on a copy of the integration's test database. It was not re-run today because the 0.8.0 qualification
matrix held that database. Its last recorded result (7 Dec) is the one in `RECEPTION-AND-MONEY.md`.

## Product decisions it depends on (RM0–RM10, `RECEPTION-AND-MONEY.md`)

- RM0: does the pilot club record payments in MatchSlot at all?
- RM3: partial payments.
- RM4: overpayment refused.
- RM5: voids after 24 h by the owner only.
- RM6: late cancellations owed.
- RM7: no-shows owed, waivable.
- RM8: refunds handed back by the owner.
- RM9: drawer per shift.
- RM10: moves re-price.

Each stays **proposed** until Paul and the club confirm it.
