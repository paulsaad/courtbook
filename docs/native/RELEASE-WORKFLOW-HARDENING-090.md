# Release workflow hardening for 0.9.0 (WS2, 10 Dec)

From the four failures on the way to the candidate 9 staging builds (#19–#22). Branch `wf/090-release-hardening`
(base `build/080-c9` `b4a7498d`). Nothing here changes the installed builds, candidate 9 or any external setting.

## 1. iOS provisioning profile fits the app (build #22)

**What failed.** #22 passed every check, then Xcode refused after ~15 minutes: the EAS-stored ad hoc profile (3 Dec)
had no Push Notifications capability, which 0.8.0's `expo-notifications` plugin requires (`aps-environment`). The
workflow builds non-interactively, so EAS skips Apple-side validation.

**Check (before any paid build).** Step "iOS entitlements this app needs" computes the app's entitlements from its
resolved config (`mobile/scripts/ios-entitlements.mjs`, introspect, as EAS prebuild applies plugins). Step "Signing
credentials are in EAS, and the iOS profile fits the app" then reads, read-only, the profile EAS will sign with
(GraphQL `provisioningProfile` content, the distribution certificate's `serialNumber`, the devices registered for the
app) and checks with `.github/scripts/ios-profile.mjs`:

| Check | Refused when |
|---|---|
| Bundle identifier | the profile's `application-identifier` is another bundle; the other MatchSlot app is named as **wrong variant** |
| Team | `TeamIdentifier` is not 28GH75WDR6, or the application identifier's prefix differs |
| Expiration | expired or unreadable (warning within 14 days) |
| Distribution kind | AD_HOC for staging/live test phones, APP_STORE for pilot; development profiles refused |
| Devices | ad hoc profile with no devices, or a device registered for the app in EAS missing from the profile |
| Distribution certificate | the certificate in EAS is not among the profile's `DeveloperCertificates` (by serial) |
| Entitlements | each one the app needs is absent (`aps-environment` → "Push Notifications capability"; `com.apple.developer.applesignin` must allow `Default`); any future entitlement is covered the same way |
| Missing / malformed | no content from EAS, no property list, malformed property list, no Entitlements |

Every refusal ends with the fix that worked for #22 (enable the capability on the App ID, regenerate the profile with
`eas-cli credentials`, reuse the certificate, keep the devices). The profile's signature is not verified (EAS fetched it
from Apple; Xcode verifies it); only its embedded property list is read. Output is a one-line summary (kind, team,
bundle, expiry, device count, certificate count, entitlement names); never profile bytes or certificates, and only the
last four characters of a missing device ID. A profile contains no private key; the certificate's `.p12` and password
fields are never queried.

**Tests.** `.github/tests/ios-profile.test.mjs` (13, synthetic profiles with throwaway self-signed certificates made by
openssl at test time) and `.github/tests/eas-credentials-check.test.sh` (25, the whole script with mocked EAS answers,
including #22 reproduced). Both in Workflow checks.

**Which profile (review 10 Dec).** The distribution EAS signs for is read from the build profile in `mobile/eas.json`
(staging → `staging` internal → AD_HOC; live → `preview` internal → AD_HOC; pilot → `pilot` store → APP_STORE). EAS keeps
one set of build credentials per distribution type for an app, and the build signs with that set: exactly one set of
the type must exist, and it is the one checked. Two sets of the type are refused as ambiguous (never "one of them
fits"); a fitting set of another type does not count.

**Limit, stated plainly.** The GraphQL field names (`provisioningProfile`, `serialNumber`, `appleDevices.identifier`)
follow eas-cli's own fragments but could not be exercised against EAS from here (no Expo access). If one is wrong the
query fails and the step refuses with "EAS query failed" before any build — it fails closed, it never passes silently.
**Before relying on it,** run the new `checks_only` input (below) once for iOS staging: every check runs, no build
starts, nothing is paid.

## 2. `checks_only` (new workflow input): read-only towards Expo

Runs every check up to the build and stops; nothing outside the runner changes:
- `eas-app-env.sh` gets `CHECKS_ONLY=true`: no `eas env:set` or `env:delete` at all (database, variant, crash-report and
  source-map settings are left as EAS holds them). Instead it checks that EAS already has the names a build would write
  (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `APP_VARIANT` for staging) and that the database URL
  EAS holds is this app's. Proven by `eas-app-env.test.sh` (only `env:list` and `env:pull` are called; a normal run, as
  the negative control, does write).
- The Build step (the only `eas build`, which is also where `autoIncrement` raises the build number) and "Where to get the
  build" are skipped. No credential command exists in the workflow; the credential check only reads.
- `.github/tests/checks-only.py` (Workflow checks) fails if any step that can change EAS is not skipped in checks_only,
  if `eas-app-env.sh` runs without the input, or if a called script gains an EAS write. Mutations: removing the skip
  from Build, or the `CHECKS_ONLY` line, each fail it.
- Manual approval is unchanged: the job still waits for Paul's `eas` approval (the reads need the Expo token).

**Proposed qualification run (not dispatched; needs the reviewer's confirmation and Paul's go):**
Actions → *Mobile build (Expo)* → Run workflow → **Use workflow from:** `wf/090-release-hardening` (commit named in
#407's last comment) → **app:** `staging` → **platform:** `ios` → **checks_only:** ticked. Paul first adds the branch
`wf/090-release-hardening` to the `eas` environment's deployment branches (as for `build/080-c9`), then approves the
waiting run. Expected: database stage check passes (record 0135; stage-record check warns "unknown" until anchored);
"Which app" prints "Checks only: EAS settings were NOT written"; the profile line shows AD_HOC, team 28GH75WDR6,
app.matchslot.mobile.staging, the expiry 2027, 1 device, 1 certificate, entitlements aps-environment and
com.apple.developer.applesignin; "Checks only (no build)" runs; Build is skipped; no new build appears on expo.dev.

## 3. Stale database stage record (#19 preparation)

**What failed.** `deployed-stages.txt` said `staging=0122` while staging was at 0135, so the candidate's own workflow
refused it. The dangerous direction is the opposite: a record ahead of the database lets a build ship calls the
database lacks, and the stage-compatibility guard trusts the record.

**Evidence, not proof (review 10 Dec).** Run history cannot prove the database's state: a migration may commit before a
later step of its run fails, a run may apply part of a list, history can be incomplete, and a rollback can fail. So
the check answers *consistent* / *stale* / *unknown*: any failed, cancelled or still-running apply or undo after the
confirming run, an untitled run, or a confirming run missing from the history read → *unknown*. Only a read of
`staging_meta.applied` (Main's preflight, with credentials) proves the stage; this check is the credential-free early
warning, and the stage-compatibility guard still follows it.

**Check.** `.github/scripts/stage-record-check.mjs`, in the build's secret-free "Database stage check" job, reads the
Staging database workflow's run history with the job's own token (`actions: read`, added; no other permission, no
database credential). The record names the run that put staging at its stage (`staging_confirmed_run=<run number>`);
that run must be the successful apply (or undo) reaching exactly that stage, and no later successful apply or undo may
have moved it. Stale in either direction → refused, naming both numbers. The existing stage-compatibility guard is
unchanged and still runs after it.

**Dependency on Main (not done here; his workflow).** staging-db.yml needs one line,
`run-name: "Staging database: ${{ inputs.action }} ${{ inputs.migrations }}"`, so each run's title says what it did,
and the record needs its `staging_confirmed_run` when it is next updated. Until both exist the check reports "cannot
tell" as a **warning** and does not block; once they exist, change the step to treat exit 3 as a failure.

**Tests.** `.github/tests/stage-record-check.test.mjs` (17): candidate 9 reproduced, record ahead, failed/cancelled/
timed-out apply after the anchor (unknown), failed undo, still-running apply, partial application, failed read-only run
(no effect), incomplete history, undo, several numbers in one run, untitled runs, lookalike titles, anchor problems.

## 4. Test environment isolation (#19/#20)

- `firebaseConfig.test.ts`: the missing-file test now asserts the missing-file guard's own message (it previously also
  accepted two other guards); the unset-variable and unreadable-path cases are asserted separately. Negative controls:
  disabling the "not set" guard fails 2 tests; disabling the unreadable-path guard fails 1.
- `firebaseEnvMatrix.test.ts` (338): every profile (staging, production, pilot, development, preview, unknown, none) ×
  APP_VARIANT (staging, unset, live, STAGING) × platform × file state (none, own, own with wrong project, other app's
  file, only the other app's variable, unreadable), against release rules written independently. Negative controls,
  each detected: variant guard off (63), cross-file guard off (13), project guard off (16), package guard off (16),
  unknown-profile guard off (49), no-push-profile guard off (65), case-insensitive variant (62).
- Whole native suite under seven environments: staging build variables, live build variables, neutral (`env -i`),
  deliberately conflicting (EAS Android pilot with APP_VARIANT=staging and a bogus live file), missing Firebase file,
  wrong Firebase project, wrong profile/variant/platform combination. Results in the WS13 report.


## 11 Dec review package (Aux)

### A. Is every claimed iOS field really returned by Expo?
Checked against Expo's own client, **eas-cli 28.2.0** (npm, unpacked locally; not a synthetic test): its GraphQL
fragments request, on `IosAppBuildCredentials`, `iosDistributionType`, `distributionCertificate { serialNumber
validityNotAfter … }` and `provisioningProfile { expiration status developerPortalIdentifier provisioningProfile
appleTeam appleDevices { identifier } }` (`build/graphql/types/credentials/*.js`). `provisioningProfile` is the
base64 profile itself. So every field the check reads exists in Expo's schema. What only a real run can show: that
Expo returns them **for this account's token** (permissions); a missing value is refused, never passed
("EAS returned no content…"). The check never requests `certificateP12`, `certificatePassword` or keystore secrets.

**Which set EAS uses.** eas-cli takes `iosAppCredentials[0].iosAppBuildCredentialsList[0]` for the app identifier and
the distribution type (`IosAppBuildCredentialsQuery.byAppIdentifierIdAndDistributionTypeAsync`). The check therefore
requires exactly one app-credentials record for the bundle and exactly one set of the profile's distribution type,
counted **before** dropping incomplete sets (an incomplete set beside a good one is ambiguous; an incomplete only set
is missing).

**Chain checked:** profile (eas.json) → app variant → bundle id → distribution type → the one set → EAS's own
certificate validity, profile status (ACTIVE) and profile expiry → the profile content: team 28GH75WDR6, bundle,
not the other app, type (devices present for ad hoc, absent for store), plist expiry, the certificate's serial among
the profile's certificates, devices registered, required entitlements (`aps-environment`,
`com.apple.developer.applesignin`), malformed/unavailable content refused.

**Negative controls** (each mutation of the check, applied locally and reverted, fails the tests):
ambiguity refusal removed; selection back to the filtered list; ACTIVE status ignored; certificate expiry ignored;
profile expiry ignored; two app records allowed (6/6 caught). Profile-content checks: `ios-profile.test.mjs` (13).

### B. checks_only cannot change anything outside the runner
`checks-only.py` now reads every script run **before** Build (9: eas-app-env.sh, secret-guard.sh,
ios-entitlements.mjs, eas-credentials-check.mjs, check-bundle.sh via `npm run check:bundle`, check-legal-pages.mjs,
eas-build-env.sh, check-api-origin.mjs, check-store-artwork.mjs) and refuses: EAS writes (build, update/OTA, submit,
credentials, env set/delete, build:version:set, init, device:create, metadata:push), a GraphQL mutation, `supabase db
push`/migrations/psql, vercel, expo publish, fastlane/altool, git push, GitHub API writes, HTTP write methods.
Two allowed reads are named: the EAS GraphQL POST carrying a `query`; `check-api-origin.mjs`'s POST/DELETE probes,
which carry a deliberately invalid bearer and must be refused by the website (they can change nothing).
Negative controls: injecting `git push`, `gh api -X POST`, `vercel deploy`, `supabase db push`, `eas update`, or
turning the credentials query into a mutation: each caught. Removing Build's skip, or eas-app-env's CHECKS_ONLY: caught.
Build number: `autoIncrement` acts only inside `eas build`, which is skipped. Push keys and credentials: no step
calls `eas credentials`. Website, store, OTA, migrations: no step can.

### C. Database stage: evidence vs proof, and when a build stops
| Result of the history check | checks_only | real build |
|---|---|---|
| consistent | go on | go on (stage-compatibility check follows) |
| stale (record ahead or behind the history) | stop | stop |
| unknown (failed/cancelled/running apply or undo, partial batch, untitled run, anchor missing, incomplete history) | warn, go on (builds nothing) | **stop** |
| checker crash | stop | stop |
Proven by `stage-policy.sh` (7 cases, the real step's script with stub gh/node; the mutation "unknown passes" is
caught). Manual interventions, a rollback done outside the workflow, a record ahead or behind the database and a
wrong database identity are invisible to run history: only Main's stage attestation (#412, `staging_meta.applied`,
18 cases incl. wrong database) proves them. When #412 is merged, a real build should require a CONSISTENT attestation;
until then a staging build depends on the history check plus Paul's row-by-row register.

### D. Proposed checks-only run (not dispatched)
Branch `wf/090-release-hardening` at the head named on #407; inputs app `staging`, platform `ios`, checks_only
ticked; Paul adds the branch to the `eas` environment and approves the job. Expected: database-stage either consistent
or "UNKNOWN … checks_only … goes on" (warning); "Checks only: EAS settings were NOT written or deleted"; "ios profile:
ad-hoc, team 28GH75WDR6, app.matchslot.mobile.staging, until …, 1 device(s), 1 certificate(s), entitlements:
aps-environment, com.apple.developer.applesignin"; "iOS profile check: AD_HOC profile fits"; typecheck, tests,
bundling, legal, API origin, artwork pass; "Checks only (no build)"; Build and "Where to get the build" skipped;
on expo.dev no new build and the staging build number unchanged.
