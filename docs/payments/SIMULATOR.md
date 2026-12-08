# Payment simulator (campaign WS1)

`supabase/tests/payments/simulator/sim.sh` drives MatchSlot's **real** payment functions against a **simulated provider**, in a scratch copy of the local test database.

The simulated provider is `provider.sql`. It models generic gateway behaviour only. **It is not Whish**: nothing in it describes how Whish behaves.

After **every** scenario the records are audited twice:

1. **`supabase/tools/finance_check.sql`** (WS4) checks that MatchSlot's own records agree with each other.
2. **`provider_audit.sql`** checks that MatchSlot's records agree with what the provider actually did:
   - **PV1:** no money recorded that the provider did not take.
   - **PV2:** no refund recorded that the provider did not pay.
   - **PV3:** the provider paid one charge back twice.

At the end, everything is settled (sweep, then reconciliation) and audited **strictly**:

- **PV4:** every provider charge is recorded exactly once.
- **PV5:** every provider refund is recorded.
- **PV6:** the money balances: provider net = collected − refunded − refunds not yet recorded.

```
PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
PSQL="sudo -u postgres psql" bash supabase/tests/payments/simulator/sim.sh        # 24 scenarios, ~20 s
PSQL="sudo -u postgres psql" bash supabase/tests/payments/simulator/controls.sh   # it must fail without its guards
```

**Safeguard.** The simulator refuses to run unless `courtbook_test` is on this machine. It works only on its own copy (`courtbook_paysim`) and drops that copy afterwards.

**Server side.** The server is modelled the way `src/lib/payments/attempts.ts` works: a callback is never believed. The server asks the provider for the attempt's status and records *that* through `record_attempt_result`.

## Scenarios (the assignment's list → executable checks)

| Assignment item | Scenario | What is asserted (and audited) |
|---|---|---|
| duplicate callbacks | S01 | `confirmed`, then `already_recorded` twice; one kept charge |
| out-of-order callbacks | S02 | After a success, a stale `pending` changes nothing and a stale `expired` is `ignored` |
| success after failure | S03 | The closed attempt is never revived: the charge is owed back (`not_confirmed`). The hold stays the player's, and a second attempt confirms |
| failure after success | S04 | `ignored`; the attempt stays `succeeded:confirmed`, the payment `paid` |
| delayed success after hold expiry | S05 | Paid after the deadline: late, owed back, hold ended. If the slot was taken by another player: theirs is confirmed, the late money is owed back, and there is one confirmed booking on the slot |
| lost callbacks | S06 | Nothing is recorded until the sweep asks; then it is confirmed once |
| lost responses | S07 | A pay request retried with the same key returns the same attempt. A recording whose answer was lost: the retry returns `already_recorded` |
| invalid callback authentication | S08 | A forged "paid" callback is pending (the provider has no charge). Players and anonymous callers cannot call `record_attempt_result`. An unknown attempt gets `attempt_not_found`. Route level: `src/app/api/pay/payRoutes.test.ts` ("the callback's own claims are ignored") |
| repeated payment references | S09 (S07a) | One provider reference for two attempts: `duplicate_provider_ref`, and the second booking is untouched |
| concurrent confirmation | S10 | 8 callbacks and 4 reconciliation runs at once: exactly one of the 12 confirms, one charge, no errors |
| cancellation during payment | S11 | Released while paying, then paid: owed back. Release and payment at the same instant: one consistent outcome. Club cancels a paid booking: `club_cancelled`. Player cancels: fee kept (D1) |
| refund success | S12 | Provider paid back, then the admin records it: the charge and the payment are `refunded` |
| refund failure | S13 | Nothing recorded. A non-admin is refused. A partial or larger amount is refused. The charge stays in the admin's queue |
| duplicate refund callbacks | S14 | The same reference again: `already_refunded`. Another reference for the same charge: refused. One provider refund cannot settle two charges |
| delayed refund callbacks | S15 | Ten days late, after the court time: flagged late (FC06) until recorded, then recorded once |
| lost refund responses | S16 | The retry returns `already_refunded`; one refund |
| refund retry | S17 | A failed refund retried under a new reference: recorded once, under the reference that succeeded |
| account deletion with an outstanding payment | S18 | Closed with a payment open, money arrives afterwards: owed back, the booking is not revived, no new attempt (`account_closed`) |
| account deletion with an outstanding refund | S19 | The charge stays owed back and in the admin's queue; the refund is recorded after the deletion |
| (extra) concurrent refund recording | S20 | Eight identical recordings at once: 1 `refunded`, 7 `already_refunded` |
| (extra) money not asked for | S21–S23 | Double charge on one attempt: `extra_charge`. Wrong amount or currency: owed back, not confirmed. A foreign reference: `unmatched` |
| (extra) start never received | S24 | Pending while unknown, then CourtBook's `unknown_timeout`; no money |
| auditors | AUD | A provider paying one charge back twice is caught (PV3, PV5) |

## Controls (`controls.sh`, in CI)

- **`CONTROL=noguard`:** recording without locks, idempotency or unique references. S01a, S10a and the audits fail.
- **`CONTROL=norefundcheck`:** refunds recorded with any amount, any number of times. S13b, S13c, S14a, S14b and S20 fail.

## Findings

**No defect was demonstrated in the payment functions.** Every scenario matches the documented rules (0105–0114). Two simulator mistakes found while building it were in the harness, not the product:

- In the S10 race, a reconciliation run can win, so the count is now across all 12 callers.
- In the S20 race, an admin typing a reference the provider never issued is a data-entry error, so S20 now uses the provider's reference only.

**Design gaps that matter before real money (not defects, not changed here):**

1. **Refunds have no provider path.** `complete_fee_refund` is an admin's record of a refund made in the provider's portal. A provider refund API or refund callbacks would need their own idempotent path, keyed by the provider's refund reference, with the same checks as S12–S20.
   - Blocked by: Whish's refund interface (questionnaire).
2. **Recording a refund is manual, so PV5 ("provider paid back, not recorded") can only be found by comparing against the provider's own refund list.**
   - Production equivalent: a refund-list reconciliation like the charge-list one.
   - Blocked by: whether Whish offers a refund list.

**Not covered:** anything Whish-specific (signatures, its status vocabulary, its timeouts). Model 1 (court price online) was not covered either: it is demo-only and unchanged.
