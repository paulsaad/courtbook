# M12 payments on live: the step map (draft for review; nothing is applied)

**Status (4 Dec):** this draft PR adds the payment migrations to the live workflow as ordered, authorized, checked steps. It does not run them. Each live run still needs:
- Paul's `live-db` environment approval;
- a verified live backup from the last 12 hours;
- the step's own typed phrase.

## Why the live database needs these steps
- The production website built from the integrated candidate (#199, M12) reads `payment_attempts` and `fee_charges` and calls 0114's functions.
- Production website D3 can't be deployed before 0105–0110 and 0114 are on live, **even with payments switched off**.
- The migrations add the payment schema only. No club changes mode, no provider is configured, and no money moves.

## The steps (in `.github/scripts/live-steps.sh`, in this order)
`… 0103, 0104, 0105, 0106, 0107, 0108, 0109, 0110, 0111, 0112, 0114`

| Step | Migration | Phrase (input `authorize`, exactly) | Preflight (read only; every part-1 row ok) | Postcheck (read only; every row ok) | Undo (separate approval; never run by the workflow) |
|---|---|---|---|---|---|
| 0105 | fee-online payments | `apply 0105 payments on live` | `m12_1_0105_preflight.sql` | `m12_1_0105_postcheck.sql` | `rollback/0105_down.sql` (refuses once fee money exists) |
| 0106 | reconciliation | `apply 0106 payments on live` | `m12_2_0106_preflight.sql` | `m12_2_0106_postcheck.sql` | `rollback/0106_down.sql` |
| 0107 | fee in whole cents | `apply 0107 payments on live` | `m12_3_0107_preflight.sql` | `m12_3_0107_postcheck.sql` | `rollback/0107_down.sql` |
| 0108 | closing accounts with fee payments | `apply 0108 payments on live` | `m12_4_0108_preflight.sql` | `m12_4_0108_postcheck.sql` | `rollback/0108_down.sql` |
| 0109 | late charges, release answer, club-cancel actor | `apply 0109 payments on live` | `m12_5_0109_preflight.sql` | `m12_5_0109_postcheck.sql` | **none: forward only** |
| 0110 | the court price is never online | `apply 0110 payments on live` | `m12_6_0110_preflight.sql` | `m12_6_0110_postcheck.sql` | `rollback/0110_down.sql` |
| 0114 | MatchSlot fault; money owed back visible | `apply 0114 payments on live` | `m12_7_0114_preflight.sql` | `m12_7_0114_postcheck.sql` | `rollback/0114_down.sql` (refuses once a fault record exists) |

These are the **same check files** the staging workflow uses (#210). Nothing was copied or forked.

## What the workflow enforces (each is tested)
1. **One migration per run.** Each payment step names exactly one file.
2. **Its own phrase, distinct from staging's.** The guard job (no secret) refuses the following before Paul is asked to approve, and the apply step checks the phrase again:
   - a missing phrase;
   - the staging phrase;
   - another step's phrase;
   - a phrase with different case or spacing.
3. **Order.** Each step first runs the previous step's postcheck:
   - 0105 needs 0104's;
   - 0111 now needs 0110's;
   - 0114 needs 0112's.
   Live keeps no record of applied migrations, so the order is proven from the schema.
4. **Real payments stay off.** Every part-1 preflight refuses a configured `app.payment_provider` other than `simulated`.
   - 0105's also refuses any club in a mode other than `simulated` or `at_desk`, and simulated mode at a non-demo club.
   - 0106–0110's and 0114's also refuse a real (non-demo) club taking fees online.
5. **All or nothing.** The migration runs in one transaction. After a lost connection the outcome is read from `txid_status`. A failed postcheck says "IS APPLIED", and nothing is undone automatically.
6. **Retired numbers.** 0094–0098 are still refused. A branch carrying one of them blocks every apply.

## Rehearsal (local scratch database; never live or staging)
- **`.github/tests/live-db-rehearsal.sh`** builds 0001–0077 plus the demo seed, like live, and runs the workflow's own step scripts through every step to 0114. **251 checks, PASS** (4 Dec, on `cand/4dec-integration` 535ce42). The payment checks include:
  - each of 0105, 0106 and 0114 is refused before every earlier step;
  - 0105 with no phrase, the staging phrase, 0106's phrase, 0111's phrase, a trailing space, or upper case: refused, schema unchanged;
  - 0105 with a real provider configured (database setting): preflight refuses, nothing applied;
  - 0106 with a planted failure at its last statement: rolled back as a whole;
  - every step applied twice: the second run is refused;
  - the end schema equals a straight build through 0114;
  - bookings, payments, accounts, clubs, courts and blocks are unchanged.
- **`.github/tests/live-db-steps.py`** (static): **169 checks, PASS**. It covers the step map, files, modes, phrases, order, no shared phrase, staging and live phrases kept distinct, and no undo in the workflow.

## Preconditions before the first live payment step (each Paul's decision)
1. **Staging first:** the same seven steps applied and accepted on staging (staging plan steps 7–9 and 14).
2. 0099–0104 applied on live.
3. A verified live backup; the counts of `payments` by kind, provider and status recorded.
4. The production website code that needs these tables is ready to deploy **after** 0114. The website currently in production keeps working at every stage; the stage-compatibility checks prove this.

## Still decided separately (not in this PR)
- Switching any club to `fee_online`.
- Configuring a real provider (G8: provider, merchant, legal).
- `NATIVE_PAYMENTS`.
- The Vercel schedule for the reconciliation sweep.
