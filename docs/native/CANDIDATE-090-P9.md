# 0.9.0 candidate proposal p9 (Aux) — PR #456, DO NOT MERGE

Status: proposal only. Nothing frozen, built, published, migrated, deployed or activated. p8 (#454, `6855d76c`) is preserved.

## 1. Exact commits

| Item | Commit |
|---|---|
| **p9 code head** | **`0d33730dbb79aba92bd1ba829d1efe68f4205c0c`** (adds the test typing fix `c524991e` to `7ed75dc0`); documents after it only. Matrix run on `ba760eff`; the only code since is the CI guard fix `6526787f` (below), re-qualified |
| Matrix head | `ba760eff84b6b749caa824d38f1b8ddb84559499` |
| p8 code head (base) | `6dfc206d` (#454 at `6855d76c` with its record) |
| Overnight corrections | `aux/090-overnight-qual` up to `b2111d7f` (code); later commits there are documents only |
| Main's journey fix | `b76811ea` (on `prep/090-readiness-int`, #455), cherry-picked with `-x` as `ba760eff`; identical change |
| Backend | Main's #441 final **`6c1b7da5`** (drafts unchanged since `b65541aa`) |
| Preserved | #449 `e79a6256`, #452 `bc20dd3e`, p4–p8, `build/080-c9` = `31002d48` |

Code changes since p8: 12 app and workflow files (83 lines added, 5 removed), plus tests and documents. Every change is
JavaScript, tests, documents or workflow: **no native change**.

| Area | Change | Commit |
|---|---|---|
| WS6 dates | `useMinuteTick`: the desk calendar, overview and booking detail, the Bookings tab and the booking page re-render at each minute while open (states, "now", check-in actions, free-cancellation cutoff) | `618f584d` |
| WS9 accessibility | The age gate and welcome step hide the app behind them from TalkBack (`importantForAccessibility`); Courts announces its map and location errors | `b9a6be95`, `5bda0c62` |
| WS13 release guard | `ota-guard.mjs --runner-env` in the Publish step refuses every `forbiddenBuildEnv` switch set in the step's own environment. The first version (`e5b7043c`, `b38c5013`) named `EXPO_PUBLIC_PUSH` inside the workflow and CI `checks` rightly failed on `ba760eff` (`check-release-excludes.sh`). Replaced in `6526787f` | `6526787f` |
| WS5 tests | `lost-response.journey.tsx` L1–L10 (own seed `seed-lostresp.sql`), runner with 3 controls | `bcbf3e3d` |
| WS3 tests | `aux_calendar_matrix.sh` (weekday, midnight, repeat, order) + Main's `price_acceptance` fix | `4c12805a`, `b2111d7f`, `ba760eff` |

## 2. Backend attestation (fresh, from an empty database at 0135)

- 14/14 draft sha256 equal `docs/club/090/backend-manifest-090.json`; `attest.py verify` PASS (14 files, base 0135, s8).
- `attest.py compare mobile/release/requirements.json`: the app's reviewed list equals the manifest.
- 0001–0135 + the 14 drafts in manifest order on a new database: schema **`bf891d4ddf74de03feca33454adcbdbd`** = manifest.
- Native contract: **PASS, 82 operations, 83 signatures** match the database.
- Required permissions: the reviewed hardening list (exactly 18 internal helpers) is enforced by `config/backendStage.js`; the access matrix (590 checks) and database enforcement suites PASS.

## 3. Qualification on `ba760eff` (clean checkout, no untracked environment files)

| Suite | Result | Class |
|---|---|---|
| App tests (jest) | 3729/3729 on `ba760eff`; **3736/3736** with the guard fix | PASS |
| Website tests (vitest) | 2410 passed, **1 skipped** (pre-existing) | PASS (+1 SKIPPED) |
| Type check, native config, shared copies | clean / PASS / match | PASS |
| Production bundles | iOS + Android | PASS |
| Layout checks (`scripts/layout/run.sh`) | rc=0, every size OK | PASS |
| Database matrix (club090, 55 suites) | 55/55 rc=0; portal 143, access matrix 590, decisions 30, races 21, scale 23, cancellation adversarial 13, DB enforcement 0 failing | PASS |
| Core database suite (with drafts) | 407 checks, 0 failures | PASS |
| Browser journeys (website, after core, CI order) | all journeys 0 FAIL (incl. `price_acceptance` 11/11 on a Saturday target); 7 controls caught | PASS |
| Price journey calendar matrix | 7 weekdays, 23:55 / 00:05 Beirut, 5 repeats, first and last: all PASS; control caught at Q2a | PASS |
| Native contract | 82 / 83 | PASS |
| Club journeys (native workspace on the real DB) | 210 PASS, 0 FAIL | PASS |
| Player journeys (090s8) | 157 passed, 0 failed, **6 skipped** | PASS (+6 SKIPPED) |
| Lost-response recovery | 10/10; controls C1–C3 caught | PASS |
| Aux adversarial controls | 9/9 caught | PASS |
| Main's controls runner | 59 caught, 0 not caught or not applied (`CLUB090 CONTROLS: PASS`) | PASS |
| Accessibility automated (`a11y`, `a11y-tabs`, `a11y-report`, new `a11yCover`, `courtsAnnounce`) | in the journeys and jest above | PASS |
| Release guards (`buildGuard`, `otaGuard`, `runtimeSeparation090`, `releaseRequirements090`, `firebaseEnvMatrix`) | in jest above | PASS |
| stage-compat (CI) | website/app calls at 0135 | EXPECTED STAGE-INCOMPATIBILITY |
| Screen readers, push, map tiles, cold start, store screenshots | — | REQUIRES PHYSICAL DEVICE |

Every other step of CI's `checks` job, run locally on the fixed tree:
- staging clean-up tests;
- legal pages 9/9, store artwork 16/16, Firebase 8/8, release manifest 15/15, release checks 16/16, API origin 12/12;
- brand exports reproducible;
- `check-release-excludes.sh` **PASS**.

**Correction:** on `ba760eff` I reported "bundles PASS" from `check:bundle` alone. That script does not include the
release-excludes check, which failed there. The step-by-step run above closes that gap.

CI on #456 at `0d33730d`: every check green except stage-compat (by design: app 51 and website 60 calls missing at 0135, 0 regressions); browser-journeys passed on a Saturday target. Details: `MORNING-HANDOVER-090-13DEC.md` §2.

## 4. Native fingerprints

| Head | live | staging | Per-platform staging (local) |
|---|---|---|---|
| p9 `ba760eff` | **`3b4eb563`** | **`ec72cce4`** | iOS `9cb61df0`, Android `8e1d3317` (CI's Android value includes the Firebase file) |
| = p8 | `3b4eb563` | `ec72cce4` | |
| map-off alternative `90210f76` | `3b4eb563` | `ec72cce4` | merges onto the overnight head without conflict |
| no-map alternative `b52ac4b9` | `22fc3a40` | `cda6ff12` | merges onto the overnight head without conflict |

## 5. Remaining blockers

See the morning handover (`MORNING-HANDOVER-090-13DEC.md` §5).
