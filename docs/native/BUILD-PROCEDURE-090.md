# 0.9.0 staging builds: readiness and exact procedure (Aux, 12 Dec; prepared, nothing built)

**Not authorized:** any build, `checks_only` run, freeze, promotion or staging change. This is the procedure for when
they are.

## 1. What the builds would contain (p8 at the frozen head)

| Item | Value (read from p8's own configuration) |
|---|---|
| Version / runtime | **0.9.0**, runtime policy `appVersion` → runtime **0.9.0**. 0.8.0 updates cannot reach 0.9.0 builds, nor the reverse |
| Build numbers | Kept by EAS (`appVersionSource: remote`; `autoIncrement` on the `staging` profile). Nothing to edit at the cut. Android goes above #21's versionCode 3, and iOS above #23's build number |
| Staging identity | name **MatchSlot Staging**; iOS and Android id **`app.matchslot.mobile.staging`**; scheme `matchslot-staging`; EAS profile `staging` → channel **`staging`**, EAS environment **`development`**, distribution internal, Android **APK** |
| Live identity (never built from here) | **MatchSlot**, `app.matchslot.mobile`, scheme `matchslot`; channels `preview` / `pilot` / `production` |
| Native fingerprints (local, p8 `db02a45c`) | live **`3b4eb563`**, staging **`ec72cce4`** (unchanged since p5: every change since is JavaScript) |
| Native change vs 0.8.0 | MapLibre React Native **11.5.2**: Android MapLibre SDK **13.6.1** (OpenGL; own OkHttp 4.12.0; default location engine, no Google Play location); iOS MapLibre Native **6.31.0**. Its `ACCESS_FINE_LOCATION` is removed by `blockedPermissions`. The location permission text is reworded. **No new iOS capability or entitlement** |
| Requirements | MapLibre needs Expo ≥ 54 (app: 58), React Native ≥ 0.80 (0.88.1), React ≥ 19.1, and Android minSdk 24. New architecture only (the app's default). Not usable in Expo Go (the app does not use it) |

## 2. Signing and provisioning (Paul confirms on expo.dev; read-only)

- **Android:** keystore "MatchSlot Staging Android (default)" for `app.matchslot.mobile.staging`. This is the same key as #21, so 0.9.0 installs over 0.8.0 without uninstalling.
- **iOS:**
  - ad hoc profile for `app.matchslot.mobile.staging` with **Push Notifications and Sign in with Apple**. That is the profile iOS #23 was built with (EAS `2a7d92d8…`); 0.9.0 needs no other capability.
  - Distribution certificate valid to 13 Nov 2027.
  - Registered devices include the iPhone 11.
  - The workflow's step "Signing credentials are in EAS, and the iOS profile fits the app" checks this read-only, and refuses if it does not fit.

## 3. Staging cannot target production

- **App and branch:**
  - `secret-guard.sh eas-target` refuses `live` and `pilot` unless the run is from `main`, before any secret is used;
  - `staging` maps only to GitHub environment `eas`, EAS environment `development` and channel `staging`;
  - the job re-checks that pairing (`eas-in-job`).
- **Inside the app:** `config/buildGuard.js` refuses a build whose profile, app variant, channel and EAS environment don't belong together (DISTRIBUTED table), and the app refuses a bundle/database mismatch at run time (`lib/variant.ts`).
- **Switches:** push and online payment stay off unless `release/requirements.json` approves them (`approvedFeatures`, absent today), whatever the EAS variables say. Updates go through the same guard (`ota-guard.mjs`).

## 4. Preconditions (in order; each is someone else's step)

1. Scope freeze of the chosen p8 head (Paul).
2. **Main's promotion PR** merged: the 14 drafts become numbered migrations 0136–0149 with the reviewed bytes. The build step "The database changes this release needs are numbered migrations" **refuses until then**, by design.
3. **Staging database at s8** (Main's runs, one file each), and `deployed-stages.txt` records it. Otherwise:
   - the build step "The recorded staging stage is not stale" refuses;
   - "Every app call works at the target database's recorded stage" also refuses: 51 calls are missing at 0135 today.
4. Fixtures `dfx-090-club.1` (Main's reviewed workflow), if the device sitting uses them.
5. Pre-check (Paul, expo.dev, environment **development**):
   - `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`, `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS`, `EXPO_PUBLIC_E2E` and `E2E_BUILD` are absent;
   - `APP_VARIANT=staging` is present.

## 5. Procedure

Link: <https://github.com/paulsaad/courtbook/actions/workflows/mobile-build.yml> → **Run workflow**.

| Run | Use workflow from | app | platform | checks_only |
|---|---|---|---|---|
| 1 | the frozen p8 branch | `staging` | `android` | **true** (all gates, no build) |
| 2 | same | `staging` | `ios` | **true** |
| 3 | same | `staging` | `android` | false |
| 4 | same | `staging` | `ios` | false |

- Approve environment `eas` when asked.
- Each run must show, in order, every step of the workflow passing, from "recorded staging stage" through "numbered migrations".
- Send me each run link. I read the logs before the next run.

**Authorization sentences (one per build):**
> I authorize a 0.9.0 staging Android build from <branch> at <sha>.
> I authorize a 0.9.0 staging iOS build from <branch> at <sha>.

**After each build:**
- record the EAS build id, the fingerprint and the build number;
- install from the build page (Android: APK link; iPhone: install page);
- Profile → About shows 0.9.0 / runtime 0.9.0 / channel staging / Code: Built-in.

**First iOS build only (Main's privacy finding 4):** check that MapLibre ships its privacy manifest.
1. On the build page, download the .ipa.
2. Rename it to .zip and open it.
3. Go to `Payload/MatchSlot Staging.app/Frameworks/`, open the MapLibre framework folder, and confirm a file **`PrivacyInfo.xcprivacy`** is there.
4. Send a screenshot.

If it is missing, App Store submission (not staging) needs our own declaration of MapLibre's API use.

## 6. If the map fails device acceptance (MAP-1–16)

| Situation | Path | Needs |
|---|---|---|
| p8 builds are already installed | **`aux/090-p8-map-off` `90210f76`**: the map is switched off in JavaScript; MapLibre stays in the build, unused, and OpenFreeMap is never contacted. Fingerprints equal p8's (`3b4eb563` / `ec72cce4`) | an **update** (OTA) only |
| No 0.9.0 build yet, or the map should not be in the binary at all | **`aux/090-p8-nomap` `b52ac4b9`**: MapLibre and its plugin removed from the build; the privacy page without OpenFreeMap; the location permission text back to 0.8.0's. Fingerprints live `22fc3a40`, staging `cda6ff12` | **new builds** |

Both keep List mode, the filters and every club page's Directions. Tests: 3713/3713 (map off) and 3644/3644 (removed).

## 7. Rollback

- **A bad update on 0.9.0 builds:** Mobile update → `rollback-to-built-in` (app `staging`), as for 0.8.0.
- **A bad 0.9.0 build:** reinstall the 0.8.0 builds from their build pages (#21 Android APK; iOS #23 install page).
  - On Android, a higher versionCode is already installed, so installing an older APK first needs an uninstall. The app's data on the phone goes, and the account and server data stay.
  - The staging database at s8 still serves 0.8.0: Main's stage-compat shows the 0.8.0 app's calls at s8 with 0 regressions.

## 8. Final build sheet and guard audit (13 Dec, WS4/WS13)

### 8.1 Exact values

| Item | Android staging | iOS staging |
|---|---|---|
| Source | the final candidate head (see the morning handover; p8 `6dfc206d` unless p9 is cut) | same |
| Version / runtime | 0.9.0 / 0.9.0 (`appVersion` policy) | 0.9.0 / 0.9.0 |
| Build number | **next = versionCode 4** (EAS remote counter; installed 0.8.0 is build 3) | **next = build 5** (installed 0.8.0 is build 4) |
| Identifier | `app.matchslot.mobile.staging` | `app.matchslot.mobile.staging` |
| Profile / channel / EAS environment | `staging` / `staging` / `development` | same |
| GitHub environment | `eas` (staging only; live/pilot only from `main`, `eas-live`) | same |
| Database | staging project `pwznauyioqykdwodwpvx` (build guard `PROJECT_REF`; app refuses a mismatch at run time, `lib/variant.ts`) | same |
| Native fingerprint (local `@expo/fingerprint`) | staging `ec72cce4` (live `3b4eb563`) | same |
| Workflow fingerprint gate | per platform (`expo-updates fingerprint:generate`); Android's depends on the CI-only Firebase file, so the build's own record is the reference | per platform |
| Map | MapLibre RN 11.5.2 (SDK 13.6.1, minSdk 24, FINE location blocked) | MapLibre Native 6.31.0; check `PrivacyInfo.xcprivacy` (§5) |
| Firebase | client file only from EAS file variable `MATCHSLOT_FIREBASE_ANDROID_STAGING`, project must be `matchslot-staging` (`config/firebase-projects.json`); a service-account key is refused | none (APNs) |
| Capabilities | — | Push Notifications, Sign in with Apple (already on the profile used by #23); nothing new |
| Signing | EAS-managed keystore (unchanged since #21) | EAS-managed ad hoc profile (unchanged since #23); register no new device unless Paul adds one |
| Switches | `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS` **absent**; `approvedFeatures` absent in `release/requirements.json` → push and online payment OFF | same |
| Crash reports / source maps | Sentry, staging only; events scrubbed (`lib/crash.ts`, `crash.test.ts`); source maps uploaded for staging only | same |

### 8.2 Guards reviewed (all present in the 0.9.0 tree)

| Guard | What it refuses | Evidence |
|---|---|---|
| `config/buildGuard.js` | profile/variant/channel/EAS-environment combinations outside the DISTRIBUTED table; a staging build pointing at the live project or the reverse; push/payment switches without `approvedFeatures`; unnumbered backend | `buildGuard.test.ts`, `firebaseEnvMatrix.test.ts` |
| `config/backendStage.js` | a backend other than the exact reviewed inventory (14 drafts, hashes, schema `bf891d4d`), unhardened helpers (exactly 18) | `releaseRequirements090.test.ts` |
| `config/releaseRuntime.js` | runtime/version disagreement; any OTA path between 0.8.0 and 0.9.0 | `runtimeSeparation090.test.ts`, `runtimeVersion.test.ts` |
| `scripts/ota-guard.mjs` + update workflow | an update whose EAS environment would fail the build guard, or hides a switch's value; a branch without the guard | `otaGuard.test.ts` |
| **New (13 Dec)** `ota-guard.mjs --runner-env`, run inside the Publish step | any `forbiddenBuildEnv` switch (push, fee payments, payment hosts, E2E, payment dev server) set in the publishing step's own environment, even empty (the bundle inlines those too) | `otaGuard.test.ts` R1–R3 |
| `secret-guard.sh eas-target` | live/pilot targets from any branch but `main` | workflow target job |
| approved-build gate | an update whose per-platform fingerprint matches no finished build on the channel | runs #67/#68 output |
| OTA order check | older code over a newer published update for the same runtime | `ota-order-check.mjs` |

**The 0.8.0 gap is closed in 0.9.0.** The 0.8.0 workflow (run from `build/080-c9`) had no switch gate; Paul's manual
pre-check 0a covered it. Every 0.9.0 update runs `ota-guard.mjs` on the pulled EAS environment and the new runner-environment
check. A 0.8.0 update dispatched again from `build/080-c9` would still lack it. Any further 0.8.0 update keeps the manual 0a.

### 8.3 Rollback procedures (prepared; none executed)

| Situation | Action | Who authorizes |
|---|---|---|
| Bad JavaScript update | Update workflow, action `rollback-to-previous` with the previous group id (staging channel), or republish the previous commit; the order check refuses older code unless rolled back through that action | Paul |
| Partial publication (one platform published) | Do not republish the other platform from a different commit. Either publish the missing platform from the **same** commit, or roll the published one back. Groups are per platform (#68: iOS `58c96d89`, Android `53e289d5`) | Paul |
| Native map failure | `aux/090-p8-map-off` as an OTA (same fingerprint), or `aux/090-p8-nomap` as new builds (§6) | Paul |
| Push malfunction | Main sets `push_delivery` off (the server stops sending at once); then an update removes the switch. Already-delivered notifications stay in the tray until read or cleared | Paul + Main |
| Wrong database compatibility | The app refuses a variant/project mismatch at start; the build guard refuses the build. If an update reached the wrong runtime it would not load (runtime pinned). Roll back the update; the database is not touched | Paul + Main |
| Failed store submission | Nothing on staging changes; fix metadata or binary and resubmit a new build number. Never reuse a build number | Paul |

## 9. Final values for the 0.9.0 staging builds (15 Dec, WS11) — supersedes the p8 names above

Prepared only. Nothing has been built or run. Every value was read from the release candidate's own files (app `mobile/` tree `66c156fa`, identical in Main's rc1 #484 `3e72d115`) or from GitHub run logs.

| Item | Value | How verified |
|---|---|---|
| Build numbers | **Android 4, iOS 5** | runs 21 (Android 2→3) and 23 (iOS 3→4) logs; no build run since (latest `mobile-build.yml` run is #23, 10 Dec). Builds started outside GitHub (EAS directly) are not visible from here: Paul confirms on expo.dev that the latest staging builds are Android 3 and iOS 4 |
| Identifiers | `app.matchslot.mobile.staging` (both), name "MatchSlot Staging", scheme `matchslot-staging`, EAS project `e55084d2…` | release manifest (staging) |
| Channel / environment | `staging` / EAS environment `development`, `APP_VARIANT=staging`, distribution internal, `autoIncrement`, `appVersionSource: remote` | `eas.json` |
| Version / runtime | 0.9.0 / 0.9.0 (`runtimeVersion.policy: appVersion`) | release manifest |
| Backend | staging project `pwznauyioqykdwodwpvx`; the app refuses to start if the bundle's database and the installed variant disagree | `lib/variant.ts`; `.github/scripts/eas-app-env.sh` takes the staging URL and key from repository secrets |
| Native fingerprints | staging `8bc51445fe839a8fd6442c7787a03dbb27db6462`, pilot `76f56534835646eca7f6b8658f8260a99fa7c37a` (clean `npm ci`; identical before and after numbering) | `release-manifest.mjs generate` |
| Clean install | the workflow runs `npm ci`; the fingerprint is refused unless `node_modules` equals the lockfile | `release-manifest.mjs` |
| Credentials | same EAS-managed Android keystore and iOS ad hoc distribution as builds 3/4; CI "credentials" job green on 15 Dec | CI; Paul confirms on expo.dev that the iOS ad hoc profile has not expired and still lists the iPhone 11 |
| Native map | `@maplibre/maplibre-react-native` 11.5.2 in `app.json` plugins; autolinked on both platforms in a local prebuild | prebuild (14 Dec) |
| Arabic | `./plugins/withLtrLayout` (English LTR interface; Arabic content shown correctly) | `app.json` |
| Production exclusions | sample club, emulator-only modules and E2E markers absent from real release exports (Android and iOS), with positive controls | `scripts/check-release-excludes.sh` (CI "checks" job) |
| Disabled features | push, photo uploads and fee payments: not set in any profile, workflow or committed `.env`; `approvedFeatures` approves none | `expected-delta.sh`, `buildGuard.js` |
| Preview dependencies | none in `package.json` (no react-native-web, test or mock libraries); `expo-web-browser` is the in-app browser for map credits and is intended | `package.json` |

**Order (agreed with Main on #483, 15 Dec):**
1. Independent review of rc1 (`REVIEW-INDEX-090.md`).
2. The promotion commit is made: 14 `git mv`, `release_set.sh` and `requirements.json` numbered. It is checked by `promote_090.sh verify` and `post-freeze-check.sh <rc1> <promoted>`.
3. Paul **freezes that promoted commit**.
4. Backup.
5. Staging migrations 0136–0149 (Main's workflow, one file at a time).
6. The stage record `deployed-stages.txt` `staging=0149` is committed. It is the only change allowed after the freeze: `post-freeze-check.sh <frozen> <build>`.
7. Website deployment.
8. Build preflight: runs 1 and 2 below, `checks_only`.
9. Authorized builds: runs 3 and 4.
10. Installation (`INSTALL-ROLLBACK-090.md`).
11. Physical acceptance.

**Runs.** Use the workflow from the branch holding the build commit (frozen + stage record):

| Run | app | platform | checks_only |
|---|---|---|---|
| 1 | `staging` | `android` | **true** |
| 2 | `staging` | `ios` | **true** |
| 3 | `staging` | `android` | false |
| 4 | `staging` | `ios` | false |

The workflow's default for "app" is **live**. Select **staging** every time.

Before runs 3 and 4:

```
CONTRACT_REF=<reviewed commit> bash scripts/release/release-verify.sh <build commit> numbered --integrated
bash scripts/release/post-freeze-check.sh <frozen commit> <build commit>
```

Both must say PASS. Send me the run links of 1 and 2; I read every step before you start 3.
