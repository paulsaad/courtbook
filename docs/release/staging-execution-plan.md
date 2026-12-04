# Staging release: the exact execution sequence (4 Dec)

**Source:** the single final candidate, Aux's `app/cand-060-staging` head as posted on #199. Nothing here is authorized. Each row needs its own approval.

**Exact runs:**
- for steps 3–10: `staging-migration-sequence.md` (S1–S16, the inputs typed exactly, expected results and stop messages);
- for G2 (steps 11 and 21): `staging-g2-deletion-worker.md` (G2-1 to G2-7).

**Approvals are separate:**
- **TR**: technical review (ChatGPT/Paul);
- **MA**: merge approval;
- **MG**: migration approval (per migration, with its typed phrase);
- **DP**: deployment approval;
- **BU**: build approval (per EAS build);
- **AC**: activation approval (per switch).

**People:** Main and Aux are the engineers; Paul approves and clicks.

| # | Step | Who | Reference | Prerequisites | Approval | Expected | Stop if | Recovery |
|---|---|---|---|---|---|---|---|---|
| 1 | Final source review | ChatGPT, Paul | PRs #199, #190, #170, #203, #207, #208, #209, #210, #212, #214 at their heads in the latest response (#215 dropped 4 Dec: not needed after the Vercel exception). #188 and #206 are docs | — | TR per PR | accepted heads | a finding | fix → re-review |
| 2 | Merge into integration, in order: #170 → #190 → #203 → #199 → #214 → #209 → #210 → #207 → #212 → #208. Then Aux's app PRs, in Aux's order. Each merge takes the published candidate resolution (`cand/4dec-integration-b`) | Main (Aux for app PRs) | candidate merge commits | 1 | MA per PR | the integration tree equals the candidate's (`git diff` empty) | the tree differs | revert the merge commit |
| 3 | Staging backup (verified) | Paul | "Database backup (verified)", source staging | 2 | Paul | kept line + sha256 | not verified | — |
| 4 | Read-only preflights: `check` (pending list = exactly 0103 0104 0105…0110 0111 0112 0114), then `privileges_0103_preflight` | Paul runs, Main reads | `staging-db.yml` | 3 | none (read only) | every row ok; the pending list exact | any other number pending | stop, report |
| 5 | `apply 0103`, then `apply 0104` | Paul | staging-db `apply` | 4 | MG each | preflight, applied, postcheck, recorded | preflight STOP; "IS APPLIED but postcheck failed" | forward only; report; 0103/0104 undo is a separate approval |
| 6 | `apply 0105` … `0110`, one run each, phrase `apply <n> payments on staging` | Paul | #210 | 5 | MG each | the same | any STOP | stop; clubs stay at the desk (the objects stay dormant) |
| 7 | Hold uploads (`0111_pause_photo_uploads.sql`, SQL editor). Then `apply 0111` (`apply 0111 photo pre-approval on staging`): schema only. **No moderator is required** (review 4 Dec); F5 reports moderators for information | Paul | #207, `docs/release/gates-0111-0112.md` | 6 (enforced order: after 0110) | MG (+ the hold) | F6 held; postcheck ok, P9 still held | F6 not held | forward only: keep or restore the hold |
| 8 | `apply 0112` (`apply 0112 apple token storage on staging`) | Paul | #207 | 5 | MG | ok; dormant | — | pause capture |
| 9 | `apply 0114` (`apply 0114 payments on staging`) | Paul | #210 | 6 | MG | ok | — | — |
| 10 | Record `staging=0114` in `deployed-stages.txt` (reviewed PR) | Main | database-checks | 5–9 | MA | CI stage-compat runs against 0114 | — | — |
| 11 | Configuration for the deployment: C7 staging variables, `PAYMENT_APP_SCHEME=matchslot-staging`, **no** `APPLE_TOKEN_KEY`, **no** `NATIVE_PAYMENTS`; C6b email templates; the native API access: **done 4 Dec** (Deployment Protection Exception, `native-api-access.md` §2); nothing more; `CRON_SECRET` for Preview, branch `staging-web` (G2, `staging-g2-deletion-worker.md` step 1) | Paul | #188 docs | 2 | Paul per item | — | — | each has its undo |
| 12 | **D1:** `staging-web` set to the merged integration head; Vercel builds it | Paul | release procedure | 9, 10, 11 | DP | Vercel built that sha | build fails | keep the previous deployment (instant rollback in Vercel) |
| 13 | Deployed-site verification: `deployed_accept` with `expected_sha`; `curl` checks (`native-api-access.md` §4); monitoring test event; sign-in email received (G4) | Paul runs, Main reads | staging-db `deployed_accept` | 12 | none beyond the run | PASS | any FAIL | Vercel rollback; report |
| 14 | Native API reachability: `check-api-origin.mjs https://staging.matchslot.app` | Aux | Aux's script | 13 | — | pass | 302 / login page | check the exception is still in place (`native-api-access.md` §2) |
| 15 | App origin switch to `staging.matchslot.app` (reviewed app PR); app DB-compat at 0114 | Aux | Aux PR | 14 | TR + MA | — | — | — |
| 16 | Android staging APK | Aux; Paul approves | `mobile-build.yml` (staging) | 15 | BU | build OK; DB stage check passes | DB stage check refuses | — |
| 17 | iOS staging ad hoc build. The isolated build `558291ec` stays as it is | Aux; Paul signs | `mobile-build.yml` | 15 | BU | the same | — | — |
| 18 | Physical-device acceptance (A17, iPhone): sign-in incl. Apple (deferred rows need dedicated Apple IDs), bookings, cancellation, games and chat, profile photo (held: upload refused), deletion (no live deletion of Paul's accounts), branding | Paul with Aux | G5 sheet | 16, 17 | — | sheet complete | a blocker | fix → new candidate |
| 19 | *(dropped 4 Dec: manual pre-approval is retired; photo activation follows the separate #222 build)* | — | #222 | — | — | — | — | — |
| 20 | Controlled activation, each separately and **not in this release**: photo uploads only after the #222 automated-screening build is accepted; native fee payments (simulated only); Apple capture (only after G2 and with dedicated test Apple IDs) | Paul | #222; CONFIGURATION §4 | 18 | AC per switch | each acceptance passes | any failure | the pause scripts / switch off |
| 21 | Monitoring verification: N1 rule test notification and the synthetic negative and positive events (`sentry-n1-synthetic.sh`; run 4 Dec, results in `staging-signin-alert-and-email.md`); G2: the deletion worker enabled on `staging-web` and its heartbeat (`staging-g2-deletion-worker.md`); P7 of the 0112 postcheck stays ok | Paul | `staging-signin-alert-and-email.md`; WP8 | 13 | creating rules = Paul's approval | emails arrive | no email | — |
| 22 | Final staging acceptance: all of the above recorded; open findings listed | Paul, ChatGPT | handover | 1–21 | Paul | GO for pilot preparation | any open blocker | — |

**No circular dependency:**
- Device tests (18) need builds (16, 17).
- Builds need the API origin (14), which needs D1 (12), which needs migrations 5–9, which need merges (2), which need technical review (1).
- Nothing in 1–9 needs a device result.
- The isolated Apple build `558291ec` already gave #192's device evidence, so step 1 doesn't wait on a build.
