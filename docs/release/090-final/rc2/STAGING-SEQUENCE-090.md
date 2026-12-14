# Staging transition 0135 → 0149: exact sequence (WS13, Main, 14 Dec)

**Nothing here is authorized or executed.** Every row marked **AUTH** needs Paul's own separate "yes"; a yes to one row
is never a yes to the next. Detail and per-file recovery: `docs/club/090/PROMOTION-SEQUENCE-090.md` (§3–§6).

**Starting state (recorded):** staging DB `pwznauyioqykdwodwpvx` at **0135**, legacy doors closed (S1), push off, no
online payment; staging website = int `e7209cba`; installed apps = **0.8.0** (and its date-rollover OTA, if published).

**Release inputs (candidate #486 `rc/090-rc2` `c3d3d0fe`, tree `2b84b7f50852335d2c941d56987da679248eaf01`; RC1 #484 `3e72d115` kept as reference):**
manifest `docs/club/090/backend-manifest-090.json`, 14 drafts (tree `8e2f2d37`), final schema `ae0d9b04…`; website src
`c7df44b1`; app `mobile/` `9c7196c8` (app code `9a55ea86`).

## Sequence

| # | Step | AUTH | Tool / input | Proceeds only if | Stops on |
|---|---|---|---|---|---|
| 0 | Independent review of #486 (ChatGPT) | Paul accepts the result | review package `REVIEW-PACKAGE-090.md` | findings resolved | any open finding |
| 1 | **Freeze**: the reviewed commit becomes the release commit (Aux's order: freeze before numbering) | **AUTH** "freeze <sha>" | one merge into `int/pilot-26nov-staging` | `git diff <sha> int` empty; Aux `post-freeze-check.sh` PASS | any diff |
| 2 | Promotion commit: records 1–3 (14 moves, `release_set.sh`, numbered `requirements.json`) | **AUTH** "promote" | `promote_090.sh promote` + `number-stage.mjs`; then `promote_090.sh verify`, `CONTRACT_REF=<frozen> release-verify.sh <promoted> numbered --integrated`, `post-freeze-check.sh <frozen> <promoted>` | VERIFIED (14 files byte-identical, contiguous, 0149 last, 0001–0135 digest `9d690edf56c022ce`, no own BEGIN/COMMIT); exactly records 1–3 | any FAIL line, any extra/missing/changed/reordered file |
| 3 | **Verified staging backup** (weekly backups do not replace it) | **AUTH** approve the run | `db-backup.yml` from the frozen branch, source staging, keep ticked | run succeeded; `Backing up: staging (project pwznauyioqykdwodwpvx…)`, `source stage: 135 applied, last 0135_push_token_possession.sql`, `RESTORE VERIFIED`, encryption check, `Kept:` + sha256; Paul compares the sha256 of his download | failed run, no Kept line; then take it again |
| 4 | Read-only checks | **AUTH** | `staging-db.yml` `check`; O1–O3 of `OWNER-READONLY-CHECKS-090.md` | staging at 0135; gates and switches as expected | any difference |
| 5–18 | **Apply 0136 … 0149, one per run** | **AUTH ×14**, each its own phrase `apply <n> <name> on staging` | `staging-db.yml` `apply`, `migrations` = one number, `expected_sha` = promotion commit, 0136 also `evidence` = `<backup run id> <sha256>` from step 3 | 0136: `evidence` backup proved (staging project, completed, restored and compared, encrypted whole, stage = staging's stage now, ≤ 12 h, no migration after it) and the job's database is the staging project; each: previous recorded, bytes = manifest = reviewed commit, preflight ok → applied → postcheck ok | any refusal, preflight STOP (nothing applied), postcheck failure (file IS applied: stop, §5 forward recovery), "undetermined" (settle with `check`, never re-run) |
| 19 | Fingerprint and verify | **AUTH** | `staging-db.yml` `verify` + attest | calibrated fingerprint = manifest; smoke, cancel, api PASS | any difference |
| 19b | Record 4: `deployed-stages.txt` `staging=0135→0149` | **AUTH** | one commit on the promoted branch (the build commit: website deploy and native builds use it) | `post-freeze-check.sh <promoted> <build>` admits exactly that path | anything else changed |
| 20 | Deploy the 0.9.0 website to staging | **AUTH** | Vercel staging project at the build commit (step 19b); `deployed_accept` with `expected_sha` | not "skipped", serves the sha, journeys PASS | wrong sha, skipped build |
| 21 | Club fixture for device tests | **AUTH** | `club_fixture_090_load` with its phrase | verify PASS | refusal |
| 22 | Native builds (Aux) | **AUTH** | EAS, staging variant | Aux preflight 32/32, contract values = frozen, `release-verify.sh` PASS | any refusal |
| 23 | Physical acceptance | **AUTH** (Paul tests) | `PHYSICAL-ACCEPTANCE-090.md` r4 | signed list | any blocker |

If a run is interrupted: `INTERRUPTED-PROMOTION-RECOVERY-090.md`. Pausing between any two files is safe (old website and 0.8.0 app keep working: below). Live (from 0093) is a separate,
later sequence; nothing here touches it.

## Compatibility during the transition (local evidence on the candidate)

Stage-compat, one stage per file (`p0136`…`p0149`, reference 0135), on the candidate:

| Client | Commit | Result at every stage 0136–0149 |
|---|---|---|
| staging website today (int) | `e7209cba` | 0 missing / 0 regression / 0 refused / 0 manual |
| 0.8.0 release website | `56e79127` | 0 / 0 / 0 / 0 |
| 0.8.0 app (Android #21) | `b4a7498d` | 0 / 0 / 0 / 0 |
| 0.8.0 app + date-rollover OTA | `31002d48` | 0 / 0 / 0 / 0 |
| **0.9.0 website** (candidate) | `3e72d115` | at `p0149`: 0 / 0 / 0 / 0 (at 0135: refused, by design) |
| **0.9.0 app** (candidate) | `3e72d115` | at `p0149`: 0 / 0 / 0 / 0 (at 0135: 54 missing, by design) |

Behavioural: the promotion rehearsal runs the 0.8.0 smoke and cancel suites after every one of the 14 files (64/64 on rc2's
gate, with int's own deployed suites: smoke 62 and cancel 34 at every stage).

- **Before step 20** staging runs the **old** website `e7209cba` against every intermediate stage: it must work at all of
  them (above). The **new** website needs 0149; the CI job `stage-compat` on #484 refuses it at 0135 **by design** (it
  says "apply the migrations above 0135 before deploying this website"). That refusal is the deployment-order rule, not
  a defect.
- **Installed 0.8.0 apps** keep working at every stage and after 0149 (above). The 0.9.0 app requires 0149 and is only
  built after step 19.

## Interrupted runs (rehearsed)

Connection cut inside a file → rolled back, not recorded, re-run applies. Answer lost after COMMIT → reported **IS
APPLIED**, a re-run is refused. Strict 0149 against an unreviewed function → refuses as a whole, stage stays 0148.
Resumption: read `check`; the next file is the first number after the highest recorded.

## Rollback limits

- **Database: forward only.** No 0.9.0 file has an undo; a defect is fixed by a new reviewed file (0150+). The step-3
  backup is restored to a scratch project for comparison, never over staging. Data changes that cannot be reversed by
  design: 0136 role collapse (`staff`→`manager`), 0141 erasures, 0148 club marks (correctable by a fix file).
- **Website: reversible.** Redeploy `e7209cba`; it works at 0149 (above).
- **App:** the staging build can be withdrawn; installed 0.8.0 apps are unaffected throughout.
