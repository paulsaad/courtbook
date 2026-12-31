# Payment lifecycle harness (C8)

| Level | What runs | Proves |
|---|---|---|
| **Mock integration** (here) | the app's `PayController`, `payView`, `startProblem` and `feeLine` over real HTTP against `standIn.ts`, which models the documented contract | the app's decisions in 24 lifecycle scenarios: one attempt per key, no second Pay while unresolved, recovery after restart, account binding, truthful wording |
| Local database + Main's simulator | **not yet possible** | needs Main's local payment simulator and the website routes running against the local stack |
| Staging | not authorized | — |

Run: `npx jest --roots "$PWD/e2e/payments" --testRegex 'harness\.test\.ts$'` (from `mobile/`).

**When Main's simulator lands:** point the `post` dependency at the website's local server instead of the stand-in, and replace each `srv.provider(...)` with the simulator's control call. The assertions stay the same.

**Contract the stand-in assumes** (any difference is a defect to raise with Main):
- the same `requestKey` always names the same attempt;
- at most 3 attempts per hold;
- `payment_open` while a page is open;
- `checking` while the provider's outcome is unknown;
- a payment after the hold ended becomes `refund_due`;
- `refunded` only once the refund is done;
- every answer goes only to the payment's owner.
