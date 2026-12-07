# Read-only finance check (campaign WS4)

```
PSQL="sudo -u postgres psql" DB=courtbook_test bash supabase/tools/finance_check.sh     # text
FORMAT=json ...                                                                       # one JSON object per finding
```

**What it reads and what it writes.**
- It reads `payments`, `payment_attempts`, `fee_charges` and `bookings`.
- It **never writes**. It runs inside a `READ ONLY` transaction with `default_transaction_read_only=on`, then rolls back. A write slipped into its query fails, and nothing changes (fixture R1). A run leaves the four tables byte-for-byte as they were (R2).

**Exit codes.**

| Exit | Meaning |
|---|---|
| 0 | No errors (warnings allowed) |
| 1 | Errors found |
| 2 | Could not run, or the database is not local |

**Local databases only.** Running it against staging or production is a separate decision of Paul's.

## Checks

| Check | Severity | Finds |
|---|---|---|
| FC01 | error | A paid payment whose booking is missing, pending or expired |
| FC02 | error | One provider reference on two charges, on two attempts, or on two payments; a charge whose reference differs from its attempt's |
| FC03 | error | A fee-only payment that is not exactly the fee; total ≠ court + fee; a fee that is negative or not whole cents; an attempt amount ≠ the payment; a kept charge ≠ the payment |
| FC04 | error | One provider refund recorded on two charges; two primary charges refunded for one payment |
| FC05 | error | Refunded ≠ charged; a refund of money never collected; a refund of a charge the rules keep; refunds over the collected total |
| FC06 | warning | Owed back for longer than `STALE_REFUND_DAYS` (7); an attempt unresolved for longer than `STALE_ATTEMPT_HOURS` (48); a court payment owed back too long |
| FC06 | error | A payment still pending while its booking is not; a fee-only payment owed back with no charge owed back |
| FC07 | error | Booking pending but payment settled; booking confirmed but fee unpaid; a payment on a desk booking; two payments for one booking; club or player mismatch between booking, payment, charge and attempt |
| FC08 | error | A paid fee without exactly one kept charge; a succeeded attempt without its charge; a kept charge on an unpaid payment; a paid payment naming another attempt; a settled payment without its time |
| FC09 | error | A finished attempt without an end time; a confirmed attempt on an unsettled payment; a kept charge on a pending or expired booking; a club or platform refund on a booking that is not cancelled (an undone cancellation); a refund before the money arrived; a confirmed fee booking still carrying a hold deadline; a refunded payment whose charge is not refunded |

**What "unexpected state transition" means here.** There is no history table, so FC09 checks end states that only a forbidden transition can produce. It cannot see a forbidden transition that ends in a valid-looking state. If the platform needs that, the answer is an append-only money ledger: the reception-money prototype `club_ledger` (#335) is the pattern.

## Fixtures (`supabase/tests/finance/finance_check.sh`, in CI)

**Negative (must report nothing).**

| Fixture | Records |
|---|---|
| N1 | The payment simulator's 24 settled scenarios: paid, refunded, owed back, late, extra, unmatched, wrong amount and currency, club and player cancellations, deleted accounts |
| N2 | The seeded local database |

**Positive (must name the check).** Each fixture makes one deliberate corruption inside a rolled-back transaction, and the check must name it.

| Fixture | Corruption |
|---|---|
| P01 | A paid payment whose booking says expired |
| P02 | Two charges with one provider reference |
| P03 | A kept charge of another amount than the fee |
| P03b | An attempt that asked a different amount than the payment |
| P04 | One provider refund recorded against two charges |
| P05 | A refund larger than the charge |
| P06 | A fee owed back for eight days (warning) |
| P06b | A payment still pending while its booking has expired |
| P06c | An attempt unresolved for three days (warning) |
| P07 | A payment attached to a desk booking |
| P07b | A confirmed booking whose fee is still unpaid |
| P08 | A paid payment whose charge record is missing |
| P08b | A succeeded attempt without its charge |
| P09 | A club-cancelled fee on a booking that is not cancelled |
| P09b | A refund recorded before the money was received |

**Read-only and exit codes.**

| Fixture | Shows |
|---|---|
| R1 | A write slipped into the query is refused (read-only transaction); nothing changes |
| R2 | A run leaves the four tables byte-for-byte as they were; exit 0 when clean |
| R3 | With an error: exit 1, findings as JSON lines |
| R4 | A database that is not local is refused (or unreachable): exit 2 |

## Not covered

- **Reception money.** Not yet a production table; its own conservation checks are in #335.
- **Coach payments.** There are none.
- **Simulated Model 1 money.** Only its arithmetic is checked (FC03).
