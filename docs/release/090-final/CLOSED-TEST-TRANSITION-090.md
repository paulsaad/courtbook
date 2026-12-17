# Closed test → production on the same Play package (WS10–WS11)

Aux, 16 Dec night. Paul approved the architecture for **preparation and local qualification only**. Nothing has been built, uploaded or reconfigured.

## 1. Identity and isolation (branch `aux/090-closedtest` `1b522b1e`)
- **Build profile `closedtest`:**
  - Android only; package `app.matchslot.mobile`; staging project;
  - native update channel `closedtest` (used by no other profile); EAS environment `development` (the staging values);
  - feature switches refused (push, photo uploads, payments).
- **Immutable identity:** the package and the update channel are both compiled into the binary. JavaScript and OTA updates cannot change either.
- **At start (`lib/variant.ts`):**

| Binary | Database it may use |
|---|---|
| `app.matchslot.mobile` on `closedtest` | staging only (refuses live) |
| `app.matchslot.mobile` on any other channel | live only (unchanged) |
| `app.matchslot.mobile.staging` | staging only (unchanged) |
| anything else | none |

- **Build guard:** the full grid, 5 profiles × 2 variants × 2 databases × 2 platforms, allows exactly 9 combinations. The pilot, production and preview profiles still refuse staging.
- **Updates:**
  - updates published to `staging`, `pilot` or `production` never reach the closed-test binary (different channel);
  - no update can be published to `closedtest` today: `ota-guard.mjs` refuses it as an unknown app, until that flow is designed and approved;
  - the runtime is the app version (`appVersion` policy), so a 0.9.0 update never reaches a later binary.
- **Existing staging phones are unaffected:** c3, the OTA tree, contains none of this.
- **Proven:** 118 tests in `closedTest.test.ts`, plus the unchanged buildGuard, variant and otaGuard suites.
- **Secrets:** none in the app beyond what every build already has: the project URL and the public anon key, set at build time from the EAS environment.

## 2. Moving to production on the same package
| Topic | Finding | What we do |
|---|---|---|
| versionCode | EAS remote versioning (`cli.appVersionSource: remote`) keeps one increasing counter per package. closedtest, pilot and production all auto-increment it | Nothing. Never build this package outside EAS. |
| Signing | Play App Signing re-signs every upload. The upload key is EAS's keystore for `app.matchslot.mobile` | Keep the same EAS credentials; never create a new keystore (a credential change is Paul's GO) |
| Upgrade | The production build has a higher versionCode, so Play updates testers in place. Its native channel is `production` and its database live | Testers' installed app becomes the live app on its next Play update |
| Sessions and tokens | supabase-js stores the session per database (`sb-<ref>-auth-token`, `-user`, `-code-verifier`), so the live client never reads a staging token. Since `1b522b1e` the app also **deletes** every other database's session keys at start, and retries until it has | A staging session can never be in a live session |
| Account records on the phone | Keyed by account id: pending reservation, payment marks, unverified bookings, welcome flag. Staging and live ids differ (separate auth databases) | Never read by a live account; removed by the existing per-account cleanup |
| Cached data | The query cache is in memory only; nothing is persisted between starts | Nothing carries over |
| Deep links | Both binaries use the scheme `matchslot` (live config). Google sign-in returns to `matchslot://auth-callback` | Staging auth must allow that redirect during the test (Main, item 1); live already does |
| Phone-level choices | Intro seen, Near me, push installation (push is off) | Harmless; they stay |
| Wrong update | A production binary on channel `production` refuses staging; a closed-test binary refuses live | Both refusals are tested |

## 3. Backend (asked of Main, #510 comment 7777531706)
1. Staging redirect `matchslot://auth-callback` (GO: configuration change).
2. `assetlinks.json` with Play's app-signing SHA-256, only if verified https links are used (app.json has none today).
3. No path from staging data into live; testers re-register on the production app.
4. Demo clubs and a reset procedure on staging; tester accounts are real sign-ups.
5. versionCode: no action.

## 4. Not in this branch on purpose
- **The production build itself.** It must be built from a later reviewed tree with the live backend. The environment-cleanup module must be in it: it ships in every binary built from this branch, and must be carried into the production line.
- **OTA to the closed-test channel.**

## 5. Update (16 Dec night, Paul's items 1, 3 and 4), branch `aux/090-closedtest` `7240f3a0`
- **Records keyed by database, not only by account id.** Every per-account key carries the database:
  - pending reservation, payment marks, unverified marks, welcome flag, closing markers;
  - desk scope (walk-ins, desk payments).

  Each database keeps its own account list. On a change of database, the other database's sessions **and** records are removed. A failure anywhere is retried at the next start. Records written before this change are read only by the package's own database, and never by the closed test.

  Proven:
  - the same account id on both databases;
  - the closed test → production upgrade;
  - cleanup interrupted at five points;
  - an interrupted migration.

  Controls: ignoring the database fails 3 tests; skipping record removal fails 2.
- **Google sign-in:** the closed test returns to `matchslot://auth-callback`. Staging auth must list it (Main; a configuration GO **before** closed-test sign-in acceptance). Callbacks for the other environment, look-alike addresses and the Site URL fallback are refused. PKCE verifiers are per database.
- **Build pipeline:** `mobile-build.yml` offers `closedtest`:
  - Android only (refused on iOS before approval);
  - main only, environment `eas`, staging stage attestation;
  - channel and profile `closedtest`.

  A real defect was found and fixed: EAS environment `development` holds `APP_VARIANT=staging`, so the profile would have built the staging package. app.config, buildGuard and firebase now ignore it for `closedtest` only, and the resolved package is still required to be `app.matchslot.mobile`.
- **Promotion to production cannot be blocked from GitHub.** No workflow uploads to or promotes in Google Play; both are manual in Play Console. The safeguards:
  1. the closed-test binary refuses the live database. A promoted closed-test build would show production users the staging data, never mix the two databases;
  2. the release name rule, printed by the workflow: "CLOSED TEST staging - do not promote";
  3. the production checklist: the production release is a new bundle built with the `production` (or `pilot`) profile. Its versionCode is checked in Play Console → App bundle explorer against the EAS build page before rollout;
  4. Paul is the only Play Console account with release rights.
