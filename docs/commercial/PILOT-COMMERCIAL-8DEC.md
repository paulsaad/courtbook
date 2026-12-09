# Commercial pilot without real payments: recommendation (WS11, 8 Dec)

Status: **decision-ready recommendation.** No policy here is implemented as final, and nothing is activated. Club management and the reception ledger (#321, #335) stay outside 0.8.0.

## Recommendation in one line

Run the North Lebanon pilot **free for players and clubs, pay at the club only, with MatchSlot's platform fee off**. MatchSlot records bookings and the price the player accepted. Money is settled and recorded at the club's desk. Whish comes later, behind explicit gates.

## Decisions for Paul

| # | Decision | Recommendation | Why |
|---|---|---|---|
| C1 | Pilot price for clubs | Free for the pilot (for example 3 months), reviewed with usage | No money flows through MatchSlot, so there is nothing to invoice yet |
| C2 | How players pay | At the club only: `at_desk` for every real club | No provider risk. The database refuses online fees for a real club until accepted-price and payment-state enforcement is complete (0133 trigger). |
| C3 | Platform fee | Off (0) until online payments | A fee can only be collected online; collecting it at the desk would make MatchSlot's money depend on each club |
| C4 | Recording cash, card or bank transfer | At the club, in its own system, during the pilot. MatchSlot's booking list is the club's daily reference. | The reception ledger (#335, RM0–RM10) is designed but not approved. Recording money in MatchSlot without it would be a half-ledger. |
| C5 | Daily reconciliation | The desk calendar's day and list views are the list of who was expected; the club ticks them against its till | Needs no new feature (an export is a later, separate request) |
| C6 | Refunds and no-shows | The club's policy, since the club holds the money. MatchSlot shows the cancellation cutoff in force when the booking was made (0127) and lets the player cancel free before it. | MatchSlot never holds pay-at-club money |
| C7 | Club reporting | Weekly: bookings per court and hour, cancellations, no-shows reported by the club. Read-only queries; no money figures. | Enough to judge value without a ledger |
| C8 | Whish | Later, after all of the gates below | See below |

## Whish activation gates (none met yet)

1. **Provider behaviour verified in writing and in a sandbox:**
   - finality (when "pending" becomes final);
   - a status endpoint per reference;
   - idempotency of a reused reference;
   - refunds (API or portal, partial or not);
   - a charge list for reconciliation.

   0132 assumes **none** of these. The verified answers set D1, the uncertainty window, and the sweep timings.
2. 0130, 0132, 0133 and the legacy **switch** applied and accepted (release graph S1). Only then can a real club be set to online fees.
3. Decisions D1 (window), D2, G1 (shared Google billing account) and G2 (screening cap) taken.
4. The finance check (FC01–FC10) and the payment simulator (S01–S44) green against the real provider adapter in a sandbox.
5. The refund operations procedure written: who pays back, with which reference, and how it is recorded (`complete_fee_refund`).

## What MatchSlot guarantees during a pay-at-club pilot (tested)

| Guarantee | Test |
|---|---|
| The player books at the price they accepted, or nothing is booked | `price/price.sh`; legacy L5 |
| The price is frozen on the booking; a later price change does not touch it | sim S44 |
| Player and club cancellations create no money record in MatchSlot | sim S44; `optional_tests` O4, O6 |
| A pay-at-club booking is never blocked by an unresolved online payment elsewhere | sim S25d, S43 |
| A walk-in is never booked twice by a retry | `desk/walkin_requests.sh` |
| Reception computers do not keep guest names and phones after sign-out | `walkInRequest.test.ts` WS10 |
| Real clubs cannot be switched to online fees by mistake | legacy L3c; `fee_online` M3b |

## Pilot simulator coverage (pay at reception)

The payment simulator (`supabase/tests/payments/simulator/sim.sh`) adds **S44**:
- a desk club books through `reserve_quoted`;
- the price is changed afterwards;
- the player cancels one booking, and the club cancels another.

Result: the bookings are correct, the price is frozen, and there are no payment, attempt, charge or refund rows. Both auditors stay clean.

What the simulator does **not** model:
- the club's own till: there is no ledger in 0.8.0;
- no-shows: the club's matter.
