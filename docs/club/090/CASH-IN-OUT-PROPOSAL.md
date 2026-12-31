# Proposal (future, not for the pilot): cash in and cash out of a drawer (Paul's D3, 12 Dec)

Status: proposal only. Nothing here is built. For the pilot, D3 applies: a drawer may close with an explained difference,
and cash taken out or put in for anything other than a booking is **never** recorded as a sale, a refund or a customer
payment.

## 1. The pilot rule (implemented)

- The drawer's expected cash = float + cash payments − cash refunds − voided cash, all from the ledger.
- Money taken out for change, a supplier, a purchase or a bank deposit, or put in to make change, is not in the ledger.
  It shows as a difference at closing, and the closing requires a written explanation (`note_required`).
- The money page says so in words: "Record only payments, voids and refunds here; cash taken out for change or expenses is
  a difference to explain, not a payment."
- Nothing in the database lets anyone record a payment without a booking, a refund without a payment, or a customer
  payment that did not happen (unchanged ledger rules).

Limit: the difference mixes two things — real cash movements and real mistakes. The owner reads the explanation.

## 2. Proposed model (after the pilot)

A new kind of drawer entry, separate from the booking ledger:

| Field | Rule |
|---|---|
| `cash_movements.id`, `session_id` | the open drawer it belongs to (refused on a closed drawer) |
| `direction` | `in` or `out` |
| `kind` | `change_float_top_up`, `bank_deposit`, `expense`, `owner_withdrawal`, `other` |
| `amount_cents` | > 0 |
| `note` | required for `expense` and `other`; the same "no customer names" hint |
| `recorded_by`, `recorded_at` | the caller and the server time (E1: no backdating) |
| `request_id` | unique, for replays |
| `voids_id` | a mistaken movement is voided by its own recorder, with a reason; never deleted |

Rules:
- Expected cash at closing = float + cash payments − cash refunds − voids + movements in − movements out.
- A movement never touches a booking, the money report's sales, the refunds or a customer's balance.
- Who: any member with an open drawer records movements in their own drawer; `owner_withdrawal` and `bank_deposit` only
  the owner (rank 3).
- The period report gets a separate "cash movements" section; sales and refunds are unchanged.
- Closed drawers stay immutable (the D1 trigger covers movements too).

## 3. Questions for Paul (before building)

1. Which kinds are needed in Lebanon's clubs (is `expense` with a receipt photo expected)?
2. Does an owner withdrawal need a second person (a manager) to confirm?
3. Should a difference above a threshold (say $5) alert the owner the same day?

## 4. Size

One draft migration (table, two functions, the expected-cash change, the immutability trigger extended), the money page
and the native drawer screen, money tests (conservation including movements) and races (movement against closing).
