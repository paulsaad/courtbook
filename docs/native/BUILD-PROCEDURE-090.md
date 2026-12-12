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
| No 0.9.0 build yet, or the map should not be in the binary at all | **`aux/090-p8-nomap` `8bd04aa8`**: MapLibre and its plugin removed from the build; the privacy page without OpenFreeMap. Fingerprints live `23a77060`, staging `91d3b629` | **new builds** |

Both keep List mode, the filters and every club page's Directions. Tests: 3713/3713 (map off) and 3644/3644 (removed).
On the removed branch, the location permission text still mentions the map provider. It must be reverted to 0.8.0's text before such a build (see the follow-up commit on that branch).

## 7. Rollback

- **A bad update on 0.9.0 builds:** Mobile update → `rollback-to-built-in` (app `staging`), as for 0.8.0.
- **A bad 0.9.0 build:** reinstall the 0.8.0 builds from their build pages (#21 Android APK; iOS #23 install page).
  - On Android, a higher versionCode is already installed, so installing an older APK first needs an uninstall. The app's data on the phone goes, and the account and server data stay.
  - The staging database at s8 still serves 0.8.0: Main's stage-compat shows the 0.8.0 app's calls at s8 with 0 regressions.
