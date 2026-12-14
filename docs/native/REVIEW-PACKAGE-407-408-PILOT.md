# Review package: #407 (release workflow + OTA hardening) and #408 (build guard) — pilot campaign, 11 Dec

Prepared by Aux for an independent reviewer. Nothing here was dispatched, built, published or configured.
**#407's protected checks-only workflow remains unauthorized; it was not dispatched. No environment branch
allowlist was changed.**

## 1. Exact heads and changed files (against each PR's base `build/080-c9` `b4a7498d`)
| PR | Head | Files |
|---|---|---|
| #407 `wf/090-release-hardening` | this commit (successor of `36ab120f`) | 22 files: `.github/scripts/` eas-app-env.sh, eas-credentials-check.mjs, ios-profile.mjs, ota-order-check.mjs, stage-record-check.mjs; `.github/tests/` checks-only.py, eas-credentials-check.test.sh, ios-profile.test.mjs, lib/profile-fixture.mjs, ota-order-check.test.mjs, ota-workflow.py, stage-policy.sh, stage-record-check.test.mjs, eas-app-env.test.sh; `.github/workflows/` mobile-build.yml, mobile-update.yml, workflow-checks.yml; `docs/native/` OTA-COMPATIBILITY-090.md, RELEASE-WORKFLOW-HARDENING-090.md, this file; `mobile/__tests__/` firebaseConfig.test.ts, firebaseEnvMatrix.test.ts; `mobile/scripts/ios-entitlements.mjs` |
| #408 `app/090-build-guard` | `e0be5ca5` | 9 files: `.github/scripts/eas-app-env.sh` (+test), `mobile/config/buildGuard.js`, `mobile/app.config.ts`, `mobile/release/requirements.json`, `mobile/scripts/ota-guard.mjs`, `mobile/__tests__/` buildGuard.test.ts, otaGuard.test.ts, firebaseConfig.test.ts |
Overlap: both touch `eas-app-env.sh` and `firebaseConfig.test.ts`; they merge cleanly into the integration trees (#420, #426) and were reviewed together.

## 2. OTA safety (WS23): what each guarantee rests on
| Guarantee | Mechanism | Evidence (negative control) |
|---|---|---|
| Older code never replaces newer code | `ota-order-check.mjs`: the latest update for this runtime on this channel (by publication **instant**) must be an ancestor of the workflow's commit (`git merge-base --is-ancestor`); same commit warns; anything unknowable refuses | 14 tests: older, diverged branch, list order vs time, **time offsets (text sort would allow; instant sort refuses)**, **missing/unreadable time**, **misleading message ("0.9.9 newest") — only the commit counts**, no commit in message, commit not in history, unreadable list. Mutation (text sort + no time check): 2 tests fail |
| Commit age alone is never trusted | The order is a git ancestry question, not a date or version string | the "misleading message" and "diverged" tests |
| Incompatible runtime refused | runtimeVersion = app version policy; an update reaches only binaries with the same runtime; fingerprint gate in mobile-build | OTA-COMPATIBILITY-090.md decision matrix; 0.9.0 club mode needs a **new binary** (see §5) |
| Staging and live separated | channel per app input (`staging` / `pilot`), profile ↔ variant ↔ database ↔ identifiers checked by the build guard; `ota-guard` runs the same guard on the update's environment | buildGuard 38 tests (16 mutations caught), otaGuard 5 tests |
| Forbidden features detected | `requirements.json` forbids `EXPO_PUBLIC_PUSH`, payment hosts etc. unless approved; an approved switch must be exactly "1"; a switch in eas.json profile env refused | buildGuard + otaGuard; `ota-workflow.py` (guard step present, fails closed if absent) |
| Database compatibility | `database-stage` job required by `target`; stage policy: unknown stage stops a real build/update, warns in checks-only | stage-policy.sh 7 cases (mutation caught), stage-record-check tests |
| Unauthorized paths | `workflow_dispatch` only; GitHub environment protection (unchanged); `concurrency: mobile-update-<app>` serializes publications, and the order check reads the channel list **inside** the serialized job, so a second publication sees the first | ota-workflow.py: 3 negative controls (no stage dependency, shallow checkout, guard call removed) |
Concurrent publication with local mocks: two runs are serialized by the concurrency group (cancel-in-progress false); the
second run's order check reads the list after the first published, so publishing the older of the two is refused
(the "older than published" test is exactly that second run). Limit: GitHub's concurrency is trusted, not simulated.

## 3. checks-only cannot change anything (WS24, #407)
`checks-only.py` reads every script the workflow runs before the Build step and fails on any of:
- **Expo variables:** `eas env:set|create|update|delete|push`;
- **signing credentials:** `eas credentials`, any GraphQL `mutation`;
- **build numbers:** `eas build:version:set`; `eas build` itself is skipped in checks-only (autoIncrement happens only inside a build);
- **external configuration:** `eas init|metadata:push|device:create`, `supabase db push|migration`, `psql`, `vercel`, `git push`, `gh api` with POST/PUT/PATCH/DELETE, `gh workflow run|release create|pr merge`, HTTP writes in scripts (the named GraphQL **query** POST and the invalid-bearer probes are the only exemptions).
Negative controls: 6 injected writes caught (git push, gh api POST, vercel, supabase db push, eas update, a GraphQL mutation); Build-not-skipped and CHECKS_ONLY-not-passed caught.

## 4. #408: wrong identities refused
Profile ↔ variant ↔ database ↔ bundle id/package ↔ channel ↔ Firebase files; unknown profile; eas.json contradictions;
unknown feature names; contradictions between approved features and forbidden env; approved switch ≠ "1"; switch set in a
profile's env. 38 tests, 16 mutations caught. `ota-guard.mjs` applies the same guard to an update's environment.

## 5. External assumptions still to confirm (not verifiable here)
1. The live App Store distribution certificate and profile (ACTIVE, not expired, Push capability) — the checks-only run (unauthorized) is what would read them.
2. GitHub environment protection rules for `mobile-build`/`mobile-update` are as documented (Paul's repository settings; not read by Aux).
3. EAS `update:list --json` keeps `createdAt` and our `[branch@sha7]` message (eas-cli 28.2.0 verified; a CLI change would refuse, not allow).
4. **Runtime of 0.9.0.** Resolved on the candidate. The branch is at **0.9.0**, a new runtime (§6.3).

## 6. Candidate review (item 12, 11 Dec evening)

### 6.1 Exact heads
| What | Branch | Commit | CI |
|---|---|---|---|
| #407 | `wf/090-release-hardening` | `52c572cecdd7efc4102ce1c84cf5be9e54484aa0` | all green (checks, credentials ×2, layout, stage-compat, web ×2) |
| #408 | `app/090-build-guard` | `e0be5ca5e2211aea470d0e873ac878e3e6428b6f` | all green |
| Native club workspace | `club/090-native` (#401) | `b1e26b9eb40561f8597052980a9d97beed1e58c9` | stage-compat red by design (see the register, E1) |
| Main backend | `club/090-integrated` (#423) | `4856164ad0cd8bb7784e1746d57cace35422abd2` | Main's |
| Integration | `int/090-pilot` (#426, do not merge) | `dd3f29ea4823063c6a6832e0b049892beaa12f0f` | — |
| **Candidate** | `cand/090-app-p1` (draft #432) | see `PILOT-090-NATIVE.md` §A1 for the head under review | — |

Both #407 and #408 are ancestors of the candidate: `git merge-base --is-ancestor 52c572ce cand/090-app-p1` and the same for
`e0be5ca5` succeed. Candidate 9 (`56e79127`), `build/080-c9` (`b4a7498d`) and `build/080-c9-r1` (`9a9dc854`) are
ancestors too, and are unchanged.

### 6.2 Function-level changes
| File | Function / part | Change |
|---|---|---|
| `.github/scripts/ota-order-check.mjs` | latest-update selection | Sorts by publication **instant** (`Date.parse`), not text; refuses a missing or unreadable time. The commit is taken from `[branch@sha7]` only and must be an ancestor (`git merge-base --is-ancestor`) |
| `.github/scripts/stage-record-check.mjs` | `parseRecord`, `derive` | Compare the recorded stage with the staging-database run history. The run history is evidence only; a stale record warns in checks-only and stops a real build |
| `.github/scripts/ios-profile.mjs` | `parsePlist`, `readProfile`, `checkIosProfile` | Decode the profile EAS will use. Check bundle id, distribution type, expiry, Push entitlement and certificate serials against the selected set |
| `.github/scripts/eas-credentials-check.mjs` | android / iOS credential selection | Reads EAS's own validity fields for the set EAS actually takes; GraphQL **query** only |
| `.github/scripts/eas-app-env.sh` | modes | **Candidate merge resolution.** int had `EAS_APP_ENV_MODE=verify` (plus `crash-reporting-env.sh`); #407 had `CHECKS_ONLY`. Resolution: a CHECKS_ONLY block checks that the needed names are present. Section 2 becomes `if CHECKS_ONLY: no-op elif verify: …`. Crash-reporting and source-map writes run only `if MODE=apply and not CHECKS_ONLY`. Test: 60/60. Removing the apply guard makes 5 tests fail |
| `mobile/config/buildGuard.js` | `profileProblem`, `checkBuildEnv`, `checkResolvedConfig`, `paymentHostsProblem`, `forbiddenFromRequirements`, `approvedFromRequirements` | Profile ↔ variant ↔ database ↔ identifiers; forbidden and approved feature switches; version == requirements; runtime policy `appVersion` |
| `mobile/config/releaseRuntime.js` (candidate) | `checkReleaseRuntime` | Requires: semver version; policy `appVersion`; requirements version == app version; version not in `supersedes`. Throws otherwise |
| `mobile/scripts/ota-guard.mjs` | main | Runs the build guard on the update's environment, then `checkReleaseRuntime`; refuses on either |
| `mobile/scripts/check-native-notifications.py`, `release-checks.nodetest.mjs`, `release-manifest.nodetest.mjs` (candidate) | N7, identity, runtime | The release version is read from `release/requirements.json` instead of a typed "0.8.0"; every superseded version must be refused |
| `.github/workflows/mobile-update.yml` | jobs | Database-stage job required; build guard and OTA guard steps; order check inside the serialized job |

### 6.3 0.9.0 cannot reach an installed 0.8.0 app by OTA
| Path to a wrong delivery | What stops it | Proof |
|---|---|---|
| Update published from the 0.9.0 tree | Its runtime is 0.9.0. Expo delivers only to binaries with runtime 0.9.0, and the installed builds are 0.8.0 (`git show b4a7498d:mobile/app.json` = 0.8.0, policy appVersion) | `runtimeSeparation090.test.ts`; N7 on the prebuilt manifest (0.9.0 live and staging) |
| Wrong channel (staging ↔ pilot), wrong variant, unknown channel | `ota-guard` (build guard on the update env) refuses | `runtimeSeparation090.test.ts` and `otaGuard.test.ts` |
| Conflicting environment variables (`APP_VERSION`, `EXPO_RUNTIME_VERSION`, `RUNTIME_VERSION` = 0.8.0; `APP_VARIANT`) | `app.config` ignores them: the resolved runtime stays 0.9.0, policy appVersion | `runtimeSeparation090.test.ts`: resolved-config matrix |
| Stale release metadata (requirements at 0.8.0 or missing; app at 0.8.0 with requirements at 0.9.0; version listed as superseded) | `checkReleaseRuntime` refuses; `checkResolvedConfig` refuses version ≠ requirements | 7-case matrix; negative control: app.json at 0.8.0 fails release-checks and release-manifest |
| Older commit published over newer | Order check (ancestry, by instant) | 14 tests, 2 mutations caught |

**Limit.** The runtime-isolation guarantee rests on Expo's documented matching of `runtimeVersion`. That matching was not
exercised against the real update service; no update was published.

### 6.4 CI and negative controls on the candidate
| Check | Result |
|---|---|
| Full jest | Local: 3430 passed, 0 failed, 0 skipped at `dabe5ee4`.<br>CI: 3418 passed, 2 skipped. The 2 CI skips are not yet identified; the same 2 appear on earlier pilot runs. They are not counted as passes.<br>Note: the test that reads `b4a7498d:mobile/app.json` from git returns early in a shallow CI checkout, so it has effect only locally, where it passed |
| `checks-only.py` | PASS (19 steps, 9 scripts) |
| `ota-workflow.py` | PASS |
| ota-order 14; ios-profile + stage-record 30; credentials 35; stage-policy 7; eas-app-env 60 | all PASS |
| `check-native-config.sh` (prebuild) | **CI failed N7** at `dabe5ee4` and `d1b4c746`: the check compared the runtime to a typed "0.8.0". Fixed at `65754441` (version read from requirements). Local result: PASS |
| release-checks 16, release-manifest 13 | PASS after the same fix. Negative control: app.json at 0.8.0 makes both fail |
| Release bundle scan (Android + iOS) | 103/103 |
| club090 journeys against the candidate tree | 207/207 |

### 6.5 Limits of the EAS credentials checks
- They read EAS through GraphQL **queries** only. They cannot see the Apple Developer portal. A certificate revoked in the
  portal but still listed by EAS would pass.
- When EAS holds several sets, the check takes the first set, which is the one EAS selects. If EAS changes that
  selection rule, the check could validate a different set.
- They were run only against recorded fixtures. **They were never run against the live credentials.** Doing so is the
  checks-only workflow run, and that is not authorized.
- `ios-profile.mjs` validates the profile it is given. Whether EAS will use that same profile at build time is
  established only by the build itself.

## 7. Every build, update and rollback path (review round 2, 11 Dec night)

Read from `mobile-build.yml` and `mobile-update.yml` at the candidate head.
- Nothing was dispatched.
- No OTA was published to test runtime separation. The evidence is the tests, plus the fact that Expo matches updates by
  runtime as documented.

| Path | Gates that run | What stops a 0.9.0 change from reaching a 0.8.0 phone | Residual risk |
|---|---|---|---|
| **Build** `mobile-build` (live / pilot / staging × android / ios) | Stage record not stale (staging). Every app call at the target's **recorded** stage. App, branch and secret placement. Target environment. iOS entitlements. Credentials, read only. Type-check and unit tests. Release bundling. Legal pages. API origin. Approved artwork. **Build guard inside `app.config`**: version == requirements, policy appVersion, forbidden switches | A build is a new binary at runtime 0.9.0, never an update. With the record at 0135, the "every app call at the recorded stage" step **fails** for 0.9.0, so no 0.9.0 build is possible until staging reaches s8 and the record moves | Credential checks are read-only and limited (§6.5) |
| **Build, checks only** | Same gates, Build step skipped; `checks-only.py` proves no write | — | Unauthorized; not run |
| **Update `publish`** | Database stage. Fingerprint matches an installed build. Approved build ids. Build guard on the update environment. **`ota-guard`** (`checkReleaseRuntime`: version == requirements, not superseded, policy appVersion). Order check (ancestry by instant). Concurrency group | The runtime is 0.9.0, so Expo delivers only to 0.9.0 binaries. The fingerprint gate also refuses an update whose native fingerprint matches no approved installed build | Runtime matching was not exercised live |
| **Update `check`** | Same as publish, without Publish | — | — |
| **`rollback-to-previous`** (`eas update:republish` of one group, one platform) | `rollback-group-check.sh`: the group is on this channel and this platform | A republished group keeps its **own** runtime. A 0.9.0 group can reach only 0.9.0 binaries, and a 0.8.0 group only 0.8.0 binaries, so rollback cannot cross runtimes | Intentionally skips the order check and the database-stage gate. Republishing an **older 0.9.0** group after the database moved forward relies on the database changes being additive (Main's expand-only rule). This is to be confirmed by Main for the 0.9.0 drafts |
| **`rollback-to-built-in`** (`roll-back-to-embedded`) | Runtime resolved from the **checked-out commit** | Only binaries of that runtime are told to run their embedded code. Run from the 0.9.0 branch it affects 0.9.0 binaries only. It never delivers new code | To roll back 0.8.0 phones it must be run from a 0.8.0 commit. This is an operator step to put in the runbook; not a safety hole |
| Local `eas update` / `eas build` by hand | None of the above | Not a supported path. It needs Expo credentials, which only the protected environments hold | The protection is GitHub's environment rules and Expo token custody (§5.2) |

## 8. Executable-path weaknesses found in the final source review (11 Dec night)

| # | Weakness | Path | Severity | Status / mitigation |
|---|---|---|---|---|
| W1 | `workflow_dispatch` runs the **workflow file of the branch chosen**. Every branch found carrying 0.9.0 club code while still saying version **0.8.0** has an older `mobile-update.yml`: no OTA guard, no database-stage job, no order check, no numbered-database rule. Its fingerprint gate **passes**, because there is no native change. Publishing from such a branch would send 0.9.0 club code to the installed 0.8.0 phones; only the environment's branch allowlist and Paul's approval stand in the way | update | **High** | **Fixed at the source for the branches Aux owns:** `club/090-native` (#401) `f3c0497a` and `int/090-pilot` (#426) `50251768` now say 0.9.0, so runtime and fingerprint both differ from every installed build (native jest 3066/3066). **Left unchanged as historical evidence (not candidates):** `int/090-native-c8` (#402), `int/090-native-q` (#420), `int/090-native-f`. **Operational check for Paul (read only):** Settings → Environments → `eas` and `eas-live` → Deployment branches must list only the frozen candidate and build branches, never `club/*` or `int/*`. Aux cannot read this setting here; changing it is not authorized |
| W2 | `rollback-to-previous` intentionally skips the order check and the database-stage gate | update | Medium | A group keeps its own runtime, so a rollback cannot cross runtimes. An older 0.9.0 group after a database change relies on Main's expand-only rule (§7) |
| W3 | `rollback-to-built-in` resolves the runtime from the checked-out commit | update | Low | Run from the 0.9.0 branch, it affects 0.9.0 phones only. To roll back 0.8.0 phones, run it from a 0.8.0 commit (runbook step) |
| W4 | The numbered-database rule inside the EAS build (`app.config` → `buildGuard`) runs on the build worker, after a build has been queued | build | Low | `mobile-build.yml` now runs the same rule **before** Build, also in checks_only. A hand-run `eas build` needs the Expo token, which only the protected environments hold |
| W5 | The credentials checks read EAS only (limits in §6.5) | build | Known | Unchanged |
| W6 | `ota-guard` reads `app.json` and `requirements.json` from the checked-out tree. A branch that edits both together (for example, numbered: true with migration paths that do not exist) would pass the guard | update | Low | The database-stage job checks every app call against the target's **recorded** stage. That stops code needing objects the database lacks, whatever the flag says |

**Fixed in this round:**
- the numbered-database rule now runs on both shipping paths (`numbered-stage.py`, 5 controls; buildGuard and otaGuard tests);
- the runtime-history test runs in CI;
- the 2 skipped tests are executed.
