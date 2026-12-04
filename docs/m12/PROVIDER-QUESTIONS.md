# Real payment provider: the outstanding questions (4 Dec)

**For Paul to send.** Nothing has been sent, no provider has been contacted, and no credentials exist.

The questions are provider-neutral: Whish Pay, or another approved Lebanese provider such as an Areeba-based card gateway. We claim **no** provider capability beyond what is published. The one published Whish fact on record is a 1% merchant rate for websites (Whish fee page, recorded 24 Nov). No official Whish developer API reference was found.

**Our model (fixed):**
- The club collects its court charge at the desk.
- MatchSlot charges the player its configurable booking fee (today $1) online, only when online fees are enabled for that club.
- MatchSlot is the merchant of record for the fee only.

**R = required before any real payment is switched on.** Everything else can follow.

| # | Topic | Question | R |
|---|---|---|---|
| 1 | Merchant onboarding | Who can be a merchant (company or individual)? What documents are needed, how long does it take, and can a marketplace or booking platform collect its own service fee? | R |
| 2 | Currencies | Which currencies can we charge in (USD, LBP)? In which currency is settlement made? Is there any conversion? | R |
| 3 | Minimum amount | Is there a minimum transaction amount? Is a $1.00 charge accepted? | R |
| 4 | Fees | What is the fee per transaction: percentage and any fixed amount, on a $1 charge? Any setup, monthly or minimum fees? | R |
| 5 | Settlement | How often, to which account, and with what statement or report for reconciliation (API or export)? | R |
| 6 | Creating a payment | What is the exact request? Is there an idempotency key (can we safely retry a create without charging twice)? How long does a payment link stay valid, and can it match our 10-minute hold? | R |
| 7 | Redirects | Where does the payer return on success, failure and cancel? Is the return URL fixed per merchant or per payment? Is anything in the return URL trustworthy? (We never trust it: the status is checked server-side.) | R |
| 8 | Webhooks | Is there a server-to-server notification? With which events and payload? | R |
| 9 | Webhook authentication | How is a notification authenticated (signature and algorithm, shared secret, IP list)? How are secrets rotated? | R |
| 10 | Duplicates | Can a notification arrive twice or out of order? Is there a unique transaction id per charge? | R |
| 11 | Status check | Is there an endpoint to read a payment's final status by our reference, for the reconciliation sweep? | R |
| 12 | Refunds | Is there a refund API, or are refunds manual in a portal? How long do they take, and what reference do we get? | R |
| 13 | Refund fees | Is the original fee returned on a refund? Is there a fee per refund? | R |
| 14 | Partial refunds | Possible? (We refund only whole fees, but need to know.) | — |
| 15 | Failed / delayed | Which states can a payment take (pending, failed, expired, reversed)? Can a "failed" payment later succeed? What is the longest delay before a final state? | R |
| 16 | Test environment | Is there a sandbox with credentials, test wallets or cards, and a way to simulate failure, pending and unknown outcomes? | R |
| 17 | Production credentials | How are they issued and stored (we put them only in the hosting environment, never in the app)? Are there per-environment keys? | R |
| 18 | Support | Who is the technical contact, at what hours? How are incidents reported, and what is the expected response time? | R |
| 19 | Disputes | How do chargebacks or disputes work, and who is liable? | R |
| 20 | Limits | Per-transaction, daily or balance caps on the merchant account? | — |

**What the code already does without the provider:**
- it never trusts the return URL;
- confirmation is idempotent and checked server-side;
- a reconciliation sweep runs;
- refunds can be recorded by hand (`complete_fee_refund`);
- uncertain outcomes are shown as uncertain.

**What waits for the answers:** the real adapter (6–11, 15), the refund path (12–13), the provider's test plan (16), and the legal and fee terms (1, 4, 19). Gate G8.
