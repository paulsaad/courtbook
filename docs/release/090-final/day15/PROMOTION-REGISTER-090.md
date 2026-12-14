# 0.9.0 promotion register: every action, its gate, and how it stops (WS34/WS19, Main, 14 Dec)

Nothing here has been run. Every row needs **Paul's separate authorization**; a "yes" to one row is not a "yes" to the next.
Revisions are proposals until frozen. Aux's rows (A-…) are taken from `docs/native/RELEASE-PREP-090.md` (#478) and are
Aux's to run.

**Inputs (proposed):** website + backend `prep/090-final-6` (#481); joint trial with Aux's #478 `joint/090-day15` (#482).
Backend: 14 reviewed drafts (`supabase/drafts` tree `8e2f2d37`), manifest `docs/club/090/backend-manifest-090.json`,
local fingerprint `ae0d9b0491245be5e59a8613edd449c6`. Staging DB at 0135 (runs the 0.8.0 app); live at 0093.

| # | Action | Authorization | Revision | Workflow / tool | Environment | Depends on | Expected output | Verification | Stop condition | Recovery |
|---|---|---|---|---|---|---|---|---|---|---|
| P1 | Independent review of #481 (and #479, #480) | Paul names the reviewer | `prep/090-final-6` head | GitHub review | — | — | Approve or findings | CI green except the by-design stage-compat refusal (see report §E) | Any finding | Fix on the branch; new head; review again |
| P2 | **Freeze** the release commit | Paul: "freeze <sha>" | the reviewed head | merge into `int/pilot-26nov-staging` (one merge) | — | P1 | int = that tree | `git diff <sha> int` empty | Any diff | Reset the int branch only with Paul |
| P3 | Promote the drafts to 0136–0149 | Paul: "promote" (A5) | frozen int | `promote_090.sh promote`, then commit | — | P2 | 14 files, drafts removed | `promote_090.sh verify`: **VERIFIED** (now also 0001–0135 unchanged, `9d690edf56c022ce`) | Any FAIL line | Discard the promotion commit (nothing applied anywhere) |
| A-1 | App-side numbering | Paul (Aux runs) | promotion commit | `mobile/scripts/release/number-stage.mjs` | — | P3 | requirements.json numbered | Aux's `expected-delta.sh` PASS **plus** the extra check proposed in §WS35 of the report | Refusal (missing/changed file) | Discard |
| P4 | Staging backup | Paul approves the run | — | `db-backup.yml` (staging) | staging | — | encrypted dump, checksum | sha256 + size recorded; kept ≤ 12 h before P5 | Failed or missing backup | Run again; never apply without it |
| P5 | Staging preflight (read only) | Paul | promotion commit (full sha) | `staging-db.yml` `check` + `c090_0136_preflight` | staging | P3, P4 | all OK | each row OK | any STOP | Nothing changed |
| P6–P19 | Apply 0136 … 0149, **one number per run**, each with its own phrase `apply <n> <name> on staging` and `expected_sha` = the promotion commit | Paul, 14 separate runs | promotion commit | `staging-db.yml` `apply` | staging | previous number applied; P5 | each: preflight OK → applied → postcheck OK | `staging_meta.applied` shows the number; postcheck rows OK | Wrong order, wrong file bytes, wrong commit, preflight STOP, postcheck STOP, unexpected history, wrong environment (no staging marker) | Forward only (`PROMOTION-SEQUENCE-090.md` §5); nothing is undone by the workflow; stop and report |
| P20 | Staging fingerprint | Paul | — | `staging-db.yml` verify + attest | staging | P19 | calibrated fingerprint = the manifest's expectation | `attest.py` | Different fingerprint | Stop; compare object by object |
| P21 | Staging verify (api, smoke, cancel) | Paul | promotion commit | `staging-db.yml` `verify` | staging | P20 | PASS | run log | any FAIL | Stop |
| P22 | Deploy the website to staging | Paul | frozen int | Vercel (staging project) | staging | P21 | staging-web at the frozen sha | `deployed_accept` (expected_sha) | Vercel skipped or wrong sha | Redeploy the previous sha |
| P23 | 0.8.0 app on staging still works (transition) | — | — | `deployed_accept` + Aux's 0.8.0 checks | staging | P19 | 0.8.0 flows PASS | journey log | Any 0.8.0 break | Stop before builds; investigate |
| A-2 | App builds (Android 4, iOS 5) | Paul (Aux runs) | joint candidate | EAS | — | P21 | builds | Aux's preflight 32/32, expected delta | any refusal | Rebuild |
| A-3 | Physical acceptance | Paul | builds | `PHYSICAL-ACCEPTANCE-090.md` r3 | staging | A-2, P22 | signed checklist | Paul's results | any blocker | Fix, rebuild |
| P24 | Live: same sequence from 0093 | Paul, separately | frozen | `live-steps.sh` | live | A-3 | — | — | — | Prepared earlier; not part of today |

**Stop conditions common to every step:** a different revision than the one authorized; a workflow input that does
not match its phrase; a database without the expected environment marker; history that is not the expected
`staging_meta.applied` sequence; any STOP row; any timeout. A timeout or skipped step is never treated as success.
