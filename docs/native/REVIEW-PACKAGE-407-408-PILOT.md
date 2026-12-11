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
4. **Runtime of 0.9.0 (finding, 11 Dec).** The native branch still declares app version **0.8.0** (`runtimePolicy: appVersion`,
   no native dependency change since `b4a7498d`). Unbumped, an update published from the 0.9.0 code would share runtime
   0.8.0 with the installed builds. The database-stage gate would refuse it on today's staging (0.9.0 needs stage s5),
   but the release decision must not rest on that: **the 0.9.0 candidate bumps the version to 0.9.0 (new runtime, new
   binary)**. Recorded as a candidate blocker; not changed here, since the candidate is not cut.
