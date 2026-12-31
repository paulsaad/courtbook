# Real payments: provider-independent readiness (5 Dec)

**Real payments stay off.** Nothing here activates anything. This page covers four things:
- what is done and verified;
- what was added on 5 Dec;
- what still depends on Whish (or another provider);
- the only safe activation order.

## 1. Verified without a provider (CI, every PR)
All on the integration line, `database-regression` in CI (latest: run 47543726207, every suite PASS):

| Property | Suites |
|---|---|
| Idempotency: one attempt per request, unique provider reference, duplicate callbacks create nothing twice | `payments/fees_callbacks.sh`, `races/idempotency_limits.sh`, `races/adversarial_m12.sh` |
| Concurrent requests: never two unresolved attempts; at most three per hold; cancel against payment | `races/booking_races_fee.sh`, `races/stress_m12.sh`, `payments/m12_m1_m3.sh` |
| Expired holds: no attempt after the deadline; a late success becomes `refund_due`, never a booking | `payments/fee_online.sh`, `races/payment_gaps_m12.sh` |
| Delayed callbacks and lost answers: money never inferred from silence; `unknown` waits | `payments/reconciliation.sh`, `src/lib/payments/*.test.ts` |
| Wrong amount or currency: refused and owed back | `payments/fee_online.sh` (A6, A13), mutants M1, M2 |
| Refunds: admin only, exact amount, recorded once | `payments/fee_online.sh` (F1–F7), mutants M8, M9, M11, M13 |
| Roles: no client can confirm or refund | `races/role_matrix_m12.sh` |
| The court price is never taken online | `payments/court_price_never_online.sh` |
| A platform fault owes the fee back once | `payments/platform_fault_owed.sh` |

## 2. Added 5 Dec (PR `pay/provider-readiness`)
- **Provider adapter test kit** (`src/lib/payments/testing/providerContract.ts`). These are the twelve things the engine relies on from any adapter:
  - an https page;
  - `unknown` is not `failed`;
  - `pending`;
  - success evidence with the exact amount and currency actually taken;
  - decline and expiry;
  - a definite refusal only as `PaymentStartRefused`;
  - a lost answer never reported as a refusal;
  - a status outage throws;
  - a callback gives only the reference;
  - a complete half-open charge list;
  - `refund()` never throws.

  It runs against the fake gateway today. **Four deliberately wrong adapters each fail exactly the check meant for them** (negative controls). A real adapter is merged only when the kit passes against the provider's sandbox; a check the sandbox cannot exercise fails as "not proven", never silently passes.
- **Overdue refunds alert** (migration **0118**, `supabase/migrations/0118_payment_refund_backlog.sql`, applied nowhere):
  - a new server-only function `payment_refund_backlog` (0106's `payment_reconciliation_health` is unchanged, so its callers, grants and re-application are unaffected); the reconciliation run reports collected fees owed back for more than 48 hours (`refunds_overdue`), and a failed read as `refund_backlog_unknown`;
  - with the existing `overdue_attempts` (uncertain payments over 48 hours) and `open_issues`, every overdue item makes the run answer 500 and sends Sentry "payment: reconciliation run needs attention" with the code;
  - tests: `payments/refund_backlog.sh` (8, incl. re-applying 0106 after 0118), `reconcile.test.ts` (+3).
- **#228** (unsafe page address after a payment was created → uncertain, not "not charged"): reviewed, merges cleanly, kept separate until its independent review.

## 3. Manual refund procedure (Whish is reported to have no refund API; to confirm)
1. **Daily:** Admin → **Payments** → "Fees owed back". Each row shows the club, court, time, amount, reason and since when.
2. **For each row:** in the Whish merchant portal, refund the player's payment by its provider reference (shown on the row). Note the refund reference Whish gives.
3. Back on the row: **Record refund** → type the refund reference → **Refunded 1.00 USD**. The database checks the amount (exact) and the reference (once only). The row leaves the list.
4. **If the portal refund fails:** do not record it. The row stays, and after 48 hours the reconciliation alert names `refunds_overdue`.
5. **Never record a refund that was not made.** A wrong record cannot be undone from the page; it needs a developer and a written note.
6. **Target:** within 2 working days. The alert fires at 48 hours.

## 4. Sentry payment alerts to create at activation (prepared, not created)

| Rule | When | Then |
|---|---|---|
| P1 reconciliation needs attention | message `payment: reconciliation run needs attention`, environment = production (staging: its own rule) | email admins; action interval 1 hour |
| P2 provider records conflict | message `payment: provider records conflict with a recorded charge` | email admins at once; interval 30 min |
| P3 provider unavailable | message `payment: provider unavailable`, seen > 5 times in 15 min | email admins |
| P4 result could not be recorded | message `payment: provider result could not be recorded` | email admins at once |
| P5 the reconciliation schedule stopped | Sentry Crons monitor for the reconciliation route (missed check-in), as for `deletion-retry` | email admins |

Each rule gets a **Send Test Notification** check when it is created (as G2 R3). P5 needs a cron monitor in the code
(like `src/lib/deletion/monitor.ts`); that is part of the activation PR.

## 5. Safe activation order (each step its own approval)
1. The **entity, Whish merchant account, written API answers and sandbox credentials** (external).
2. **The Whish adapter**, with:
   - the kit passing against the sandbox;
   - the callback verification method;
   - `listCharges`, or a separately approved alternative (otherwise every run fails on purpose: `coverage_attempts_only`).
3. **#228** merged, and the refund-backlog draft numbered as a migration.
4. **Staging:**
   - the migration;
   - `PAYMENT_PROVIDER=whish` on staging;
   - DB setting `app.payment_provider='whish'`;
   - `NATIVE_PAYMENTS=1` and `PAYMENT_SITE_URL`;
   - one test club set to `fee_online`;
   - an app build with `EXPO_PUBLIC_FEE_PAYMENTS=1`.
5. **The reconciliation schedule on staging:**
   - plain Enable;
   - permanence checked as in G2 (CLI `inspect`, no `activeUntil`);
   - the Sentry rules created and tested.

   **Caution:** a static schedule added to `vercel.json` starts **active in production** at the next production deployment. Add it only in the release that activates payments, after production has `CRON_SECRET`, or the route answers 503 on every run.
6. **Sandbox end to end:**
   - success, refusal, pending, unknown, late success after expiry, duplicate callback, wrong amount, manual refund recorded;
   - then an independent payment review (M13).
7. **Production:**
   - the live migrations (0105–0110, 0114, then this draft);
   - one club, small volume;
   - a daily refund check;
   - Sentry rules live.

## 6. Still dependent on the provider (full classification and the question list: `WHISH-READINESS.md`)
- The real API: start, status, callback signature or verification, charge list, refund (if any), payment-link lifetime against the 10-minute hold, idempotency key.
- Sandbox credentials and test controls (for the kit's driver).
- Fees, settlement, limits, disputes.
- The merchant of record (the operator entity) and the lawyer's view on fee refund terms and Model 2.
