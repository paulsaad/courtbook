# Whish Pay readiness: what exists, what is simulated, what is missing, and the questions for Whish (6 Dec)

**Status (Paul, 6 Dec): preparation continues, but online payment is no longer assumed mandatory for the initial pilot; the decision is open.** Eventually each club chooses online, at reception, or both (club-management proposal, PR #287). **Real payments stay off.** No Whish credential exists anywhere; nothing here contacts Whish. The adapter
(`src/lib/payments/whish.ts`) is a stub that refuses every start. This page classifies every part of the payment path
and ends with the one question list to send Whish (Paul sends it; Main does not contact providers).

Legend: **Done** = implemented and tested in CI against the database and the fake gateway. **Simulated** = works only
with the simulated provider. **Missing** = code still to write. **Needs Whish** = cannot be written or chosen without a
written answer, credentials or a sandbox.

## 1. Classification

| Area | State | Where / what |
|---|---|---|
| Model 2: the $1 fee online, court price at the desk; the court price never online | **Done** | 0105, 0110; `payments/court_price_never_online.sh` |
| Sessions: one **attempt** per request; our attempt id is the external reference, never reused; ≤ 3 attempts per hold; never two unresolved; the 10-minute hold is never extended | **Done** | 0105; `races/booking_races_fee.sh`, `races/stress_m12.sh` |
| Starting a payment: only a definite refusal ends an attempt (`PaymentStartRefused`); a timeout, 5xx or unreadable answer leaves it unresolved and the status decides | **Done** | `provider.ts`, `guard.ts` (15 s start, 10 s status, 20 s list; answers validated; https page on allowed hosts only) |
| Callbacks: only *which attempt* is read; the server then asks the provider; repeats and forgeries can only cause another question | **Done** (generic) | `api/pay/callback/[provider]` |
| Callback authenticity (signature, source) | **Needs Whish** | Q19–Q27 (signature: Q24) |
| Replay and idempotency: `record_attempt_result` records once; duplicate callbacks and repeated status answers create nothing twice | **Done** | `payments/fees_callbacks.sh`, `races/idempotency_limits.sh` |
| Late payment (success after the hold ended) → fee owed back, never a booking | **Done** | `payments/fee_online.sh`, `races/payment_gaps_m12.sh` |
| Duplicates (a second success, a charge nobody can match) → owed back / conflict, alert | **Done** | 0105, 0106; reconciliation tests |
| Wrong amount or currency → refused and owed back | **Done** | `fee_online.sh` A6, A13 |
| Uncertain answers: `unknown` is not `failed`; "never heard of it" believed only after 30 min | **Done** | `attempts.ts` (`UNKNOWN_GRACE_MINUTES`) |
| Status polling (sweeper) and reconciliation run, watermark, overlap, 48-hour overdue alert, refund backlog alert | **Done** (engine) | `attempts.ts`, `reconcile.ts`, 0106, 0118 |
| Reconciliation window values (overlap 60 min, max 24 h) | **Placeholder; needs Whish** | `RECONCILE_DEFAULTS`; Q28 |
| Provider's list of charges (finds money taken without an attempt of ours) | **Needs Whish** | `listCharges`; without it every real run fails on purpose (`coverage_attempts_only`) |
| Reconciliation schedule and its Sentry cron monitor | **Missing** | activation PR (READINESS §4 P5, §5 step 5) |
| Refunds: admin records a refund made in the Whish portal, exact amount, once | **Done** (manual) | Admin → Payments; READINESS §3 |
| Refunds through an API | **Needs Whish** | Q29–Q31 |
| Platform fault (our side failed after payment) → fee owed back once | **Done** | 0114; `payments/platform_fault_owed.sh` |
| Cancellations: the fee rule (D1) on cancellation; closed accounts | **Done** | 0105, 0108 |
| Admin visibility: payments list, fees owed back, CSV export | **Done** | `/admin/payments`, `/api/payments.csv` |
| Accounting: matching Whish's settlement report to our records | **Missing; needs Whish** | Q38–Q40 |
| Whish's own fees (what we receive per $1) | **Needs Whish** | Q3; decides whether a $1 fee is viable |
| Currency: USD only; amounts in whole cents | **Done** (USD) | 0107; LBP deliberately not supported (Q16) |
| App (native) return to the app after paying | **Done** (gated by `NATIVE_PAYMENTS`) | `appReturn.ts`, `native.ts`, `api/native/pay/*` |
| The Whish adapter (`startAttempt`, `attemptStatus`, `callbackAttemptId`, `listCharges`, `refund`) | **Missing; needs Whish** | `whish.ts`; must pass the 12-check contract kit against the sandbox |
| Provider contract kit (12 checks; 4 negative controls) | **Done** (against the fake gateway) | `testing/providerContract.ts` |
| Simulated end to end (demo clubs) | **Simulated** | `simulated.ts`, `api/pay/simulate` |
| Sentry payment rules P1–P4 | **Prepared, not created** | READINESS §4 |

**What is deliberately not assumed.** Community reports (link works once, expires after ~5 minutes; a reused reference
replays the old request; the callback is sent once and never on expiry; refunds only from registered server IPs) shaped
the design defensively, but **none is relied on as fact**. Each is a question below.

**One architectural risk to settle first: fixed IP addresses.** If Whish requires API calls (or refunds) to come from
registered IP addresses, our server cannot meet it as it is: Vercel functions have no fixed outgoing address. The
options would be Vercel's static-IP feature (a paid plan feature), a small fixed-address relay, or doing that operation
by hand in the portal. Q36 decides this before any adapter code.

## 2. Questions for Whish (send as one list; ask for written answers and API documentation)

**Account and money**
1. Can a Lebanese company (or an individual) be the merchant for an online booking platform? Which documents?
2. Separate **sandbox and live** credentials? Can we have a second set for a staging environment?
3. Your fee per collection: fixed, percentage, minimum? Does it differ for a wallet payment vs a card? Who bears it?
4. Settlement: currency, account, schedule (daily, weekly), and minimum payout.
5. Limits: minimum and maximum amount per payment; daily or monthly limits. Is **1.00 USD** accepted?
6. Disputes or chargebacks: is there a process, a time limit, and how are we notified?

**Starting a payment (Collect)**
7. Please confirm the current endpoints, headers and authentication for sandbox and live (we have seen `POST /payment/collect` with `channel`, `secret`, `websiteurl`).
8. The `invoice` / external reference: maximum length and allowed characters? (Ours is a 36-character UUID.)
9. If the **same reference** is sent twice: a new link, the old link again, or an error?
10. How long is a payment link valid? Can we **set** the expiry (we need about 8 minutes)?
11. Can one link be paid **more than once**? Can it be paid **after** it expires?
12. Which fields does the payer see (merchant name, description)? Length limits?
13. Which answer means a definite refusal to create a payment, as opposed to a temporary error?

**Status (server to server)**
14. Is there an endpoint to ask the status of a payment **by our reference**? Request and response, please.
15. Which statuses exist (e.g. pending, success, failed, expired, cancelled)? Which are final?
16. Does a success answer include **your transaction id, the amount and the currency actually collected**? Is any payment in a currency other than the one requested possible?
17. What does it answer for a reference you have **never seen**? Is that distinguishable from an error?
18. How soon after the payer pays does it show success? Rate limits on this endpoint?

**Notifications (callbacks)**
19. Is there a **server-to-server** notification, or only the browser redirect (`successCallbackUrl` / `failureCallbackUrl`)?
20. When is it sent: success only, failure, expiry, cancellation?
21. Is it **retried** if our server does not answer 200? How often, for how long?
22. Fields sent, and from which IP addresses?
23. Can redirects be sent to an app link (custom scheme), or only to https?
24. Is the notification **signed**? If so: algorithm, key, which fields, and an example.
25. Can a notification arrive **before** the status endpoint shows the same result?
26. Can two notifications arrive for one payment?
27. Any notification for a refund or reversal?

**Transaction list (reconciliation)**
28. Is there an endpoint listing **all successful collections in a time range**, with our reference, your id, amount, currency and time? Pagination? How far back? How long after a payment does it appear?

**Refunds**
29. Is there a **refund API**? Full and partial? By your transaction id? Is it idempotent (a repeated request refunds once)?
30. Time limit for refunds? Is your fee returned to us on a refund?
31. If refunds are portal-only: who can do them, and does the payer get notified?

**Operations and security**
32. Planned maintenance or outage notices: how are merchants told?
33. Time zone of all timestamps in answers and reports.
34. How do we rotate the `secret`? Can old and new work together for a short time?
35. Do you store anything about the payer that we receive? Data-processing terms?
36. **Must any API call (including refunds) come from registered IP addresses?** Which calls?
37. Do you issue receipts to payers? Any tax (VAT) handling on our side or yours?

**Accounting**
38. A settlement report: format, frequency, and does each line carry **our reference**?
39. Are fees shown per transaction or in total?
40. How are refunds and chargebacks shown in settlement?

## 3. After the answers (each its own approval; READINESS §5 is the full order)
1. Main maps every answer onto this table and the adapter interface, and lists anything that changes the design (Q10, Q19, Q28, Q36 are the likely ones).
2. The adapter, with the contract kit passing against the **sandbox**; a check the sandbox cannot exercise fails as "not proven".
3. Then READINESS §5 steps 3 to 7.
