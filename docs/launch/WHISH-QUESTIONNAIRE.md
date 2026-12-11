# Whish: final questionnaire (for Paul to send; nothing has been sent)

**Status.** Prepared on 7 Dec. MatchSlot has not contacted Whish. Paul sends it, ideally by e-mail, so the answers are in writing.

**Context to send with it (one paragraph).** MatchSlot is a booking platform for sports courts in North Lebanon. In the first pilot, players pay the court price to the club at its desk, and MatchSlot takes no money. Once Whish is in place, MatchSlot would charge players its own **online booking fee**, about $1 per booking, through Whish. The court price would still be paid to the club in person. MatchSlot never collects money on behalf of clubs.

Each question says which part of MatchSlot it unblocks, so an incomplete answer can be followed up precisely.

## A. Eligibility and contract
1. Can a Lebanese registered company receive online payments, as a merchant, for its own service fee? Can an individual? Which documents are needed, and how long does onboarding take?
2. Is our model allowed under your terms: a platform charging its **own** fee, with no collection for third parties? Are there restrictions on marketplaces, bookings or sports?
   - *Unblocks: the merchant-of-record decision; the legal pages.*
3. Which entity signs, and which bank account receives settlement?

## B. Money and fees
4. What is the fee on a $1 payment? Is it 1% with **no fixed or minimum charge**? Is there any monthly, setup or withdrawal fee?
   - *Decides whether a $1 fee, or a lower one, is viable at all.*
5. Which currencies can be collected and settled (USD, LBP)? If LBP, at what rate, set when?
6. Per-transaction, daily and balance limits for a merchant account.
7. Settlement: how often, to which account, and is there a statement per settlement listing each transaction (an API or an export)?
   - *Unblocks: reconciling settlements (finance check FC06).*

## C. The integration (server to server)
8. Please send the **official API documentation**: endpoints, authentication, sandbox and live hosts.
9. Creating a payment:
   - Can we send **our own reference** (we use one per attempt), and is it echoed in every answer?
   - Is there an **idempotency key**, so that a retried request never creates a second payment?
   - *Unblocks: the provider adapter; simulator S07 and S09.*
10. Is there a server-to-server **status endpoint** for a payment? What are **all** its states (pending, paid, failed, expired, unknown, reversed …), and can a "failed" payment later become "paid"?
    - *Unblocks: the status mapping; simulator S02–S04 and S24.*
11. **Callbacks:**
    - Is there a server-to-server notification, or only a browser redirect?
    - Is it **signed**, and how is the signature verified?
    - Does it retry, how often, and for how long?
    - Can it arrive twice, or out of order?
    - *Unblocks: the callback route; simulator S01, S02, S06 and S08. MatchSlot never trusts a callback's content: it always asks the status endpoint. A signature only filters noise.*
12. How long does a payment page stay valid (reported: 5 minutes)? Can it be set to match our 10-minute hold? What happens to a payment completed after expiry?
    - *Unblocks: simulator S05.*
13. Is there a **list of transactions** (by time window), with what delay, paging and retention?
    - *Unblocks: the reconciliation run; simulator S21–S23.*
14. Can a payment be charged twice, or for a different amount, on one page? How do we see it if it happens?

## D. Refunds
15. Is there a **refund API**, or are refunds made by hand in a portal?
    - What is the refund reference?
    - Can a refund fail, be partial, or be repeated?
    - How long until the player sees it?
    - Is there a **list of refunds**?
    - *Unblocks: the refund path. Today refunds are recorded by hand (`complete_fee_refund`); simulator S12–S20 shows what that path must survive.*
16. Fees on refunds. Is the original fee returned?

## E. Testing, disputes, security
17. Sandbox: credentials, test wallets, and how to produce failure, pending, expiry, late success and duplicate notifications.
18. Disputes and chargebacks: the process, the deadlines, and who bears the cost.
19. Security requirements on our side: IP allow-listing (we have no fixed IP), key rotation, and how a compromised key is revoked.
20. A technical contact, and support hours, for incidents.

## What MatchSlot does with the answers
- An adapter behind the existing provider interface (`src/lib/payments/provider.ts`), contract-tested against the sandbox.
- The provider-independent simulator (#338), re-run with the real status vocabulary.
- **Nothing goes live** until the staging sandbox run passes failure, pending, unknown, late and duplicate cases, and Paul approves.
