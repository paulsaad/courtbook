# MatchSlot 0.9.0: proposed scope-freeze candidate, consolidated review report (round 2, Aux, 11 Dec night)

This is the one report for the candidate. It supersedes `READINESS-REGISTER-090-FINAL.md` wherever the two differ.

**Status: proposed for scope freeze, NOT frozen, NOT merged.**
- Nothing was merged, migrated, built (EAS), published (OTA), loaded, signed, configured, submitted, deployed or activated.
- The only exception is outside Aux's control: Paul merged #433 into `int/pilot-26nov-staging` (`568006c0`), and that merge
  is integrated here.

## 1. Identity of the candidate

| Item | Value |
|---|---|
| Candidate | `cand/090-app-p1` (draft #432), **`4db1c1227cc649b7281026d20cfeb77edb9a5ba8`**, tree `3c7e5b21e2f35854d7daad8db3cc269e2d2a0efb`. Later commits, if any, are documents only: check with `git diff --stat 4db1c122 HEAD -- mobile supabase src .github`. |
| Application tree | `mobile/` `f7e00e0066555622d64aa9d13dacf39556709065` |
| Database tree | `supabase/` `ef570bd5…`<br>`supabase/migrations` `c986c569…` (identical to int `568006c0`; numbered base 0135)<br>`supabase/drafts` `0a1455c0…` (identical to #423 `4856164a`) |
| Website tree | `src/` `4d473c57…` |
| Native fingerprint | live `9ef577909ff30f3783d5d2b40cacaf6e50a9b75a`, staging `aef294df785f27824c20cb02e2a7cfba21321d9d`. Different from candidate 9's, as expected for a new binary |
| Version / runtime | 0.9.0, policy appVersion. 0.7.0 and 0.8.0 are superseded |
| Components, all ancestors of the candidate | Main backend #423 `4856164a`<br>int `568006c0` (includes #433 `d6438516`)<br>#407 `52c572ce`<br>#408 `e0be5ca5`<br>candidate 9 `56e79127`<br>`build/080-c9` `b4a7498d`<br>`9a9dc854` |
| Native club code | Identical to `club/090-native` (#401) `888e8d0a` for `app/desk`, `components/desk`, `lib/desk` and the photo picker. #401 received the candidate's fixes by cherry-pick |
| Changed files | `docs/native/CANDIDATE-090-CHANGED-FILES.txt`: 492 files against int `568006c0` (410 added, 82 modified) |
| Required database | **Stage s8**: 0135 plus 14 drafts, in Main's stage-plan order, 0144 last. Numbering and final order are Main's. `requirements.json` has `numbered: false`, so the release manifest and the release doctor **refuse** until the drafts are numbered |

## 2. What changed in this round

| Review item | Change | Commit |
|---|---|---|
| 1. Release requirements | `requirements.json` describes 0.9.0: minMigration 0135 plus stage s8 (`numbered: false` fails closed); contract #423 `4856164a` (not #374); 135 app functions generated from the source; 0.9.0 blockers. The 0.8.0 file is kept byte for byte in `release/history/`. New `app_functions.sh`: 135/135 functions present and executable at s8, with a control | `4aed356b` |
| 1. Stage records | The candidate records staging=0135 (`9a9dc854`, from candidate 9's build branch). Integration still says 0122 (#419 corrects it). The gates are unchanged; see §4 | — |
| 4. No silent skip | CI fetches `b4a7498d` and generates the photo fixtures. `REQUIRE_HISTORY` and `REQUIRE_PHOTO_FIXTURES` turn a missing input into a **failure**. The 2 CI skips were the real-image tests in `e2e/photos/photoLifecycle.test.ts`. CI now runs 3507 tests with 0 skipped | `c1e7939c` |
| 4. photoPreapproval | **A real race, harmless before the fix.** A tap handler from a render made before a failed refresh still said "moderation on" and opened the picker. Nothing was sent: the second read before upload refused. Fixed: the tap also reads the query cache's latest state. A deterministic reproduction fails without the fix | `c1e7939c` |
| 4. Paths | Every build, update and rollback path, with its gates and residual risks (review package §7) | `docs` |
| 5. Fixtures | Corrected `dfx-090-club.1` contract:<br>- one lane per phone, fresh generation per session;<br>- F5 starts with $36 owed;<br>- K2 shortens 120 → 90 min (60-min minimum, 30-min grid);<br>- synthetic identities and phone policy;<br>- non-demo clubs vs simulated payments;<br>- removal coverage of every 0.9.0 table;<br>- **R1**: the append-only ledger and access log block plain removal, which is Main's decision | `DEVICE-ACCEPTANCE-090.md` |
| 6. Setup screen | "Visible to players", "Approved by MatchSlot" and "Setup: n missing" are three lines. A published club with missing items gets a warning. The word "bookable" is gone | `a3336d4b` |
| 6. Usability | Keyboard behaviour on every desk screen with a field (persist taps; iOS keyboard insets), including booking and reports, which lacked it. Names up to 2 lines. Source audit `deskUsability` (66 checks, 2 controls) | `a3336d4b` |
| 7. Privacy | A revoked membership drops that club's cached reads at once (`deskIsolation` I11; fails without the fix). `PRIVACY-090.md` reconciles data, storage and declarations: no new manifest type is needed. Open decisions D1–D4 | `b9082c82` |
| 3. #433 | Integrated, then qualified on the candidate: post-S1 rehearsal 53/62/34 (closed) and 52/63/34 (open), 26 controls exact, `run.sh` 404/404 | `e46f6c77` |
| 8. Phase B | Mandatory before the commercial pilot, in every document | `4db1c122` |

## 3. Evidence, by kind, all on candidate `4db1c122` (code identical to `e46f6c77`)

### 3a. Independently reproducible: commands anyone can run on the candidate, local only
| Check | Command (repo root unless noted) | Result |
|---|---|---|
| Full unit tests (mobile, CI flags) | `cd mobile && REQUIRE_HISTORY=1 REQUIRE_PHOTO_FIXTURES=1 npx jest --ci` | **3507 passed, 0 failed, 0 skipped** (237 suites) |
| Type-check | `cd mobile && npx tsc --noEmit -p .` | clean |
| Native configuration (prebuild) | `cd mobile && bash scripts/check-native-config.sh` | PASS (N7: runtime 0.9.0 live and staging) |
| Release bundles | `cd mobile && bash scripts/check-release-excludes.sh` | 103/103, PASS |
| Release scripts | `node --test mobile/scripts/*.nodetest.mjs` | api-origin 12, firebase 8, ios-push 2, legal 9, artwork 16, release-checks 16, release-manifest 15: all pass |
| Release doctor | `cd mobile && node scripts/release-doctor.mjs --profile staging` | **BLOCKED**: 16 PASS, 4 BLOCKED (database stage not numbered, backend contract report, …), 3 REPORTED, 2 UNVERIFIED. No FAIL |
| Workflow protections | `checks-only.py`, `ota-workflow.py`, ota-order 14, ios-profile + stage-record 30, credentials 35, stage-policy 7, eas-app-env 60, rollback-group 12, approved-build-gate 36 | all pass |
| Stage-compat at s8 | `STAGE_PLAN=supabase/tests/club090/stage_plan.txt REPO_ROOT=$PWD bash .github/tests/{mobile,website}-stage-compat/run.sh HEAD:s8:s8` | mobile 0/0/0/0; website 0/0/0/0 |
| Native contract | `python3 supabase/tests/club090/native_contract.py check` (club090 at s8) | PASS, 74 operations |
| App functions at s8 | `bash supabase/tests/club090/app_functions.sh club090s8` | 135/135, control caught |
| Backend suites at s8 | `DRAFT_0144=1 bash supabase/tests/club090/build.sh club090s8`, then each suite with `SRC=club090s8 DRAFT_0144=1` | 31 of 32 PASS: access matrix, adversarial (except M10), audit, notes, conservation 40/40, contention 91, customers, desk, history, definitions, finance ×2, first owner, gate audit, hours races, late arrival, money examples, money races 45, onboarding*, overview, payment idempotency, perf, permission races 20, portal 115, reschedule, shorten, staff close, stress 25, team, reads; cancel_cause* PASS. **adversarial M10 FAIL**: a test-data defect in Main's suite, not s8 (§5, E6). *Built at partial stages by design, without 0144 |
| Club journeys (native ↔ backend) | `cd mobile && DRAFT_0144=1 PORTAL=$PWD/.. bash e2e/club090/run.sh` | **207/207** at s8 |
| Player journeys | `cd mobile && bash e2e/journeys/run.sh 090s8`; `bash e2e/journeys/recovery-run.sh 090s8` | 147 passed, 6 not run in this suite; recovery 5/5 door allowed + 5/5 refused. Of the 6: 5 are the recovery tests (they run only in the separate recovery run, where all passed); 1 is PA-0, which needs a server *without* 0130 and does not apply at s8 |
| Post-S1 verification (#433) | `bash supabase/tests/legacy/post_s1_verify_local.sh` (needs `supabase/tests/run.sh` first) | PASS; run.sh 404/404 |

### 3b. CI (GitHub Actions), read from the run logs
| Head | Result |
|---|---|
| Candidate `e46f6c77` | checks: success (jest **3507 passed, 0 skipped**; the history fetch and photo fixture steps ran); credentials, layout and web: success |
| Candidate `4db1c122` (code), CI read on `7613da32` (same code, documents added) | **checks success** (jest 3507 passed, 0 skipped); **database-regression success** (72 of 72 suites); **browser-journeys success** (14 of 14); credentials, layout, web ×2: success. stage-compat: the newest-migration gates fail by design (§4); the s7 gate step passes. On `4db1c122` itself the two long jobs were cancelled by the document push, not failed |
| #407 `52c572ce`, #408 `e0be5ca5` | all green |

### 3c. External dependencies (not verifiable here)
- Expo matches updates by runtime as documented; no update was published.
- Apple portal state of the certificate and profile.
- GitHub environment protection.
- EAS `update:list` format.
- The real Supabase Auth service, used by the fixtures.

### 3d. Physical-device and emulator evidence
- **None for 0.9.0 club mode.**
- No emulator either: this machine has no KVM and no Android SDK, and no Apple tooling.
- Web previews remain labelled as web previews.
- Phase A and Phase B (`DEVICE-ACCEPTANCE-090.md`) are both mandatory before the commercial pilot.

## 4. Why stage-compat stays red, and why it is not weakened
- The gate checks the app and website at the newest **numbered** migration (0135) against the record (candidate 0135,
  integration 0122).
- 0.9.0 needs 14 **drafts**, which no numbered stage contains. The gate therefore fails correctly, and will pass only when
  Main numbers the drafts.
- The added s7 gate step (#426 and the candidate) passes. s8 passes locally (§3a).
- Not bypassed, not weakened.

## 5. Register

**Engineering defects.**

| # | Item | Owner | Status |
|---|---|---|---|
| E1 | Stage-compat red until the drafts are numbered | Main | open (by design) |
| E2 | N7 / release checks typed 0.8.0 | Aux | fixed (round 1) |
| E3 | 2 CI skips | Aux | **fixed**: identified and executed (0 skipped) |
| E4 | Runtime history test returned early in CI | Aux | **fixed**: fetched, and fails without it |
| E5 | photoPreapproval intermittent | Aux | **fixed**: a real stale-render race, reproduced deterministically, closed |
| E6 | `adversarial_inputs.sh` M10 picks a booking ending at closing time, so `quote_move` answers `no_price_rule` | Main | **open**, reported on #423 (7631902269) with a proposed fix |
| E7 | `deskIsolation.test.tsx` alone leaves query garbage-collection timers, so jest does not exit without `--forceExit` (pre-existing; full runs unaffected) | Aux | open, minor |
| E8 | `club/090-native` is not an ancestor of the candidate (content synced by cherry-pick; desk code identical) | Aux | traceability note |

**Backend and server items.**

| # | Item | Owner | Status |
|---|---|---|---|
| D3 | B7: notes at account closure | Main | open |
| R1 | Append-only ledger and access log versus fixture removal | Main decides | open |
| — | Fixture phone form that cannot reach a real line | Main | open |
| — | Draft order: `build.sh` (0145–0149 before 0150) vs stage plan (0150 before 0145). Both pass here | Main confirms | open |
| — | Reviewed backend head with the latest decisions and the privacy correction | Main | open. The candidate integrates #423 `4856164a`, the latest published head |

**Product decisions.**

| # | Item | Owner | Status |
|---|---|---|---|
| P1 | Privacy D1: the text says clubs record their customers' data; how a non-user asks for removal | Paul (Main's page) | open |
| P2 | Privacy D2/D3: notes at closure; names in the append-only money records | Paul, Main | open |
| P3 | Main's five (#433 report): D-A1, D-R1, D-P1, D-M1, OD-2 | Paul | open |

**Operations needing Paul's authorization.**
- **A1:** freeze this candidate after independent review.
- **A2:** #419, then Main's numbering and staging migrations to s8.
- **A3:** fixture generations of `dfx-090-club.1`, and `dfx-080-c9.1`.
- **A4:** EAS staging builds of 0.9.0.
- **A5:** dispatch #407 checks-only.
- **A6:** Phase A and Phase B on both phones.
- **A7:** first owners for real clubs, before real use.
- **A8:** store, production, push, payments (later).
