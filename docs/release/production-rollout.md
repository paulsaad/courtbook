# Production rollout plan (4 Dec). NOT authorized; nothing has run.

## Baseline and target
- **Live database:** 0093 (`deployed-stages.txt`: `live=0093`).
- **Target:** the staging release schema, 0001–0114, without 0094–0098 (retired) and 0113 (unused).
- **Live website:** the CourtBook production deployment of `main`. Live apps: CourtBook 0.3.0 internal builds (live database).

## What staging proves and what it can't
- Staging rehearses every migration on real staging data, with the **staging** workflow.
- Live is changed only by **`live-db.yml`**, which adds what staging lacks:
  - it runs from `main` only;
  - the guard job needs the typed project ref;
  - it needs a verified live backup from the last 12 hours, checked against its sha256;
  - TLS is verified against the reviewed CA;
  - each step runs in one transaction, with `txid_status` settling an interrupted commit;
  - it applies no seed, test suite or undo.
- The staging workflow can't substitute for it.

## Live steps: what exists and what is missing

| Step | Live workflow today (after #170, #190, #207) | Note |
|---|---|---|
| 0099, 0100, 0101, 0102 | yes | planned since 0.5.0 |
| 0103 | yes (#170) | |
| 0104 | yes (#190) | text only |
| **0105–0110, 0114 (payments)** | **draft #218** (4 Dec; not executed): steps 0105–0110 after 0104 and 0114 after 0112, phrase `apply <n> payments on live`, rehearsed locally | review #218 |
| 0111, 0112 | yes (#207), with their own live phrases | 0111 lands held, like staging |

### Live payment steps (proposal of 4 Dec night, now draft PR #218; not executed)
Mirror #210 inside `live-steps.sh` and `live-db.yml`:
- **Steps** `0105`, `0106`, `0107`, `0108`, `0109`, `0110` after `0104`, then `0114` after `0112`. One migration per step, so each needs the previous step's postcheck.
- **Phrase** per step: `apply <n> payments on live`. The guard job refuses a wrong phrase before approval, and the apply step checks it again, as for 0111.
- **Checks:** the existing `supabase/live/m12_*` preflights (part 1) and postchecks (all). Each preflight already proves real payments are off.
- **Bypass:** remove the "never a step" wording only for these numbers. 0094–0098 stay refused.
- **Tests:** extend `live-db-steps.py` (static) and `live-db-rehearsal.sh` (0077 → 0114 with the payment steps).
- **Why it is needed:** the website code (#199) reads `payment_attempts` and `fee_charges` and calls 0114 functions. **D3 (the production website) can't deploy before these are applied**, even with payments switched off.

## Order (each line its own approval)
1. **Staging acceptance** complete (staging plan, step 22).
2. **Live configuration:**
   - domain `matchslot.app` attached to the production project;
   - live Supabase SMTP and templates (C6, C6b production);
   - live redirect URLs (keep the CourtBook ones until R6);
   - live Apple provider client `app.matchslot.mobile`;
   - C7 production variables. No `APPLE_TOKEN_KEY` and no `NATIVE_PAYMENTS` at first.
3. **Live backup** (verified, same day).
4. **Live migrations, one approved run each:** 0099 → 0100 → 0101 → 0102 → 0103 → 0104 → [0105 … 0110, after #218 is reviewed and merged] → 0111 (with C8 and the hold) → 0112 → 0114.
   - Before each: its preflight, run on its own.
   - After each: its postcheck. Record `live=<n>`.
5. **D3: the production website.** Requires 4 completely. Then the same verification as staging step 13, against `matchslot.app`.
6. **The old-address move** (`CANONICAL_ORIGIN`, `OLD_HOSTS`): only after G7.
7. **Production app builds** (Android, iOS) from the same head.
8. **Apple capture and deletion on production (before the iOS submission).** Sign in with Apple stays in the iOS release scope (decided 4 Dec), and Apple requires apps that offer it to revoke tokens when an account is deleted. So, each with its own approval:
   - G2 on production, with the 5 Dec lessons: plain Enable, permanence proved by `vercel schedules inspect` (no `activeUntil`), `live-db` → `worker_check` with `worker_expected` = `active` (#252), and the Sentry alert delivery tested (R3 in `staging-g2-deletion-worker.md`);
   - `APPLE_TOKEN_KEY` and the Apple variables;
   - the production iOS build with capture and deletion on;
   - acceptance with dedicated test Apple IDs (RV-E1, RV-0112 1–7) beforehand on staging.
9. **Store submissions:** G9, including the support page live and support replies verified. iOS only after step 8; Android does not wait for it.
10. **Activation**, each its own approval:
   - photo uploads (O1/O2 on production);
   - fee payments: real payments **only** after G8 (provider, merchant, legal).

## Stop conditions
- Any preflight STOP.
- A postcheck failure. The workflow then says "IS APPLIED": stop, report, no undo without approval.
- `txid_status` other than committed or aborted.
- The backup proof failing.
- The deployed website's stage-compat showing anything missing.
- A sign-in email failing.
- Any monitoring alert during the rollout window.

## Forward recovery
- **Payments:** dormant while clubs stay at the desk.
- **0111:** keep or restore the hold.
- **0112:** pause capture.
- **0103:** exact re-grant, by separate approval.
- **0104:** text undo.
- **Website:** Vercel instant rollback to the previous production deployment, valid only while the previous code is compatible with the new schema. Every step is additive, and stage-compat proves compatibility.
