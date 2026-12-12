# MatchSlot 0.8.0 candidate 8: staging build readiness (Aux, 9 Dec)

**Status: READY TO BUILD once Paul authorizes it.** Every check that code can run passes on a clean checkout of
candidate 8. Nothing was built, published, installed or configured. The external rows (§4) are Paul's to confirm.

## 1. What is being built

| Item | Value | Verified how |
|---|---|---|
| Branch | `cand/080-app-8` | `git ls-remote origin cand/080-app-8` |
| Commit | `56c55b2fbfa8007bd9c7d45f1529719ed7c2ea26` | clean worktree, `git rev-parse HEAD` |
| Tree | `c57b957ea4d49c1b75a25106b5221f03d5c05731` | `git rev-parse HEAD^{tree}` |
| `mobile/` tree | `8222dbcdbc28124e09ae0cdce052bdb219c6a52d` | `git rev-parse HEAD:mobile` |
| Backend / native | `46b92d9b` / `eed139f3` | the cut record |
| Backend contract | `2aaac88ada2a1edec86fae7616ea12f15716f9cd` | manifest verify, `--backend-contract 2aaac88a` |
| Manifest | `docs/native/release/manifest-080-c8.json` (on `app/080-p0j` at `99cf09e3`) | `PASS this is the reviewed candidate 56c55b2fbfa8 for staging` |
| Native fingerprint | `f9a193d7365639b9fae1c5a6c9509c276b8f74ce` | manifest |
| Lockfile | `mobile/package-lock.json` sha256 `b7a1997e2a61d6a0…` (unchanged since candidate 7) | `sha256sum`, `git diff 4cc1d65a` empty |

## 2. Release doctor on the clean checkout (`node scripts/release-doctor.mjs --profile staging --full --backend-report /tmp/native-db/080t.json`)

Every code check passed:

| Check | Result |
|---|---|
| Identity | `app.matchslot.mobile.staging` (Android and iOS), name "MatchSlot Staging", scheme `matchslot-staging`, updates `u.expo.dev/e55084d2…` |
| Version and runtime | 0.8.0 / 0.8.0 |
| Channel and environment | channel `staging`, EAS environment `development` |
| Staging/production separation | every profile's app, environment and channel are on one side only |
| Development tools | no dev client, dev menu or test switch in store profiles or dependencies |
| Artwork | every staging icon and splash file is the artwork approved on 25 Nov ("STG" on charcoal) |
| Native configuration (prebuild) | Android manifest, iOS Info.plist and privacy manifest checks PASS |
| iOS push entitlements | present in both apps, but unused while push is off |
| Type check / unit tests | tsc clean / **2650 of 2650** |
| Release bundle | test tools excluded (positive control included) |
| Backend contract | stage 080t: 0 FAIL, 0 UNAVAILABLE |

The doctor's overall answer is **BLOCKED**. The reasons are the external and later steps below, never code:

- Firebase and APNs rows are Paul's reports (push is off, so they don't affect this build).
- Physical-device acceptance is still to come.
- Device-ID privacy wording is in Main's store doc.
- The `candidate-cut` and `backend-on-staging` blockers listed inside the frozen `release/requirements.json` describe candidate 7 and are now **stale**. Candidate 8 is cut, and staging is at 0135. The file is inside the frozen candidate, so it is not edited; the next successor updates it.

## 3. Release bundle content scan (A1, 9 Dec)

I exported real release bundles (`expo export:embed --dev false`, the step an EAS release build runs) for Android
and iOS twice:
- as the staging app, with the staging database;
- as the live app, with the live database.

Each bundle was searched for the following, and every hit was read in context:

| Searched for | Found | Verdict |
|---|---|---|
| `service_role`, `sb_secret_` | supabase-js documentation comments and its key-format check only | no key |
| fixture password names, `rehearsal-password`, fixture ids `de00000…` | none | clean |
| `courtbook.test` | one code comment (naming conventions) | no account |
| `localhost`, `127.0.0.1`, `:8081` | React Native's inert dev-server fallback, and the app's own refusal of a non-local payment dev server | no endpoint used in release |
| `DevMenu` | React Native's no-op release stub (`show() {}`) | no menu |
| `push-diag-panel`, `injectReceived`, `Push diagnostics` | none | test tools excluded |
| `e2e-games`, `design-preview` routes | registered, but each redirects home unless it is a test build (`E2E_SCREENS` / `TEST_BUILD`). The staging app *is* a test build, so the component preview stays reachable from About; this is approved | as designed |
| the other environment's project ref | one each: the mapping table `PROJECT_REF` / `BUNDLE_ID` that makes the app **refuse** a mismatched database (`lib/variant.ts`) | as designed |
| the bundle's own database | `rawUrl` = its own project only | correct |
| permissions | Android blocks 11 permissions (camera, microphone, location, storage, media, overlay); iOS has no usage text it does not need (prebuild check) | as approved |

**Fail-closed behaviour:**
- **Wrong database.** The installed app compares its own identity with its database address. On any mismatch it shows "connection blocked" and connects nowhere.
- **Forbidden switch at build time.** Nothing in candidate 8 refuses one; G4 is Paul's visual check.
  - **Successor #396** (`app/080-build-guard` `8dd6c1fc`) makes a distributed EAS build refuse itself if `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`, `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS`, `EXPO_PUBLIC_E2E` or `EXPO_PUBLIC_PAYMENT_DEV_SERVER` is set, if the profile builds the wrong app, or if the database is the other one.
  - It is not in candidate 8, so for this build G4 stays a manual check.
  - If push were set by mistake, the server still refuses registration while `push_delivery` is off (0135).

## 4. G4: Paul's check of the EAS environment (before the build authorization)

1. Open **https://expo.dev/accounts/paulsaad/projects/courtbook/environment-variables** (signed in as `paulsaad`).
2. Choose the environment **development**. The staging profile builds from it (`eas.json` → `staging` →
   `"environment": "development"`).
3. Read the list of names:
   - **Must be absent:** `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`, `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS`, `EXPO_PUBLIC_E2E`, `EXPO_PUBLIC_PAYMENT_DEV_SERVER`, `MATCHSLOT_STAGING_EAS_PROJECT_ID`.
   - **Must be present:** `EXPO_PUBLIC_SUPABASE_URL` (value `https://pwznauyioqykdwodwpvx.supabase.co`), `EXPO_PUBLIC_SUPABASE_ANON_KEY` (staging anon key), `MATCHSLOT_FIREBASE_ANDROID_STAGING` (file, secret).
   - **Unchanged since 0.7.0:** `EXPO_PUBLIC_APPLE_DELETION`, `EXPO_PUBLIC_APPLE_TOKEN_CAPTURE`, `EXPO_PUBLIC_SENTRY_DSN`.
4. Send one screenshot of the names, with the values hidden. That screenshot is the G4 evidence.

Stop if `EXPO_PUBLIC_PUSH` or `EXPO_PUBLIC_FEE_PAYMENTS` is listed in **development**. Do not delete it yourself. Tell me first, because removing a variable changes external configuration and needs its own decision.

## 5. Pre-build checklist (Aux, immediately before the authorized build)

| # | Step | Expected |
|---|---|---|
| P1 | Fresh clone: `git clone --branch cand/080-app-8 --single-branch https://github.com/paulsaad/courtbook.git c8 && cd c8` | — |
| P2 | `git rev-parse HEAD HEAD^{tree} HEAD:mobile` | `56c55b2f…`, `c57b957e…`, `8222dbcd…` |
| P3 | `git status --short` | empty |
| P4 | `git show origin/app/080-p0j:docs/native/release/manifest-080-c8.json > /tmp/m.json` (fetch `app/080-p0j` first) | — |
| P5 | `cd mobile && npm ci && node scripts/release-manifest.mjs verify /tmp/m.json --profile staging --backend-contract 2aaac88a` | `PASS this is the reviewed candidate 56c55b2fbfa8 for staging` |
| P6 | `node scripts/release-doctor.mjs --profile staging` | every code row PASS |
| P7 | Paul's G4 screenshot (§4) received; Main's final database verification green (smoke and cancellation in the 11:00–19:00 Beirut window) | both present |
| P8 | Paul's written build authorization | present |

## 6. The build commands (NOT run; awaiting authorization)

From `mobile/` of the P1 checkout, signed in to EAS as `paulsaad` (`npx eas-cli@latest whoami`):

```
npx eas-cli@latest build --profile staging --platform android --non-interactive --no-wait
npx eas-cli@latest build --profile staging --platform ios --non-interactive --no-wait
```

- **No OTA.** `eas update` is not part of this; the build carries its own bundle. Never `--auto-submit`.
- **iOS:** internal (ad hoc) distribution for the registered iPhone 11. If EAS asks to add a device or regenerate the provisioning profile, stop and ask Paul; that changes Apple credentials.
- **Android:** APK (`"buildType": "apk"`), internal distribution.
- **Build number:** the profile has `autoIncrement` with `appVersionSource: remote`, so EAS raises the build number. The version stays 0.8.0.

## 7. Post-build checklist (Aux, on the finished builds, before Paul installs)

| # | Check | Expected |
|---|---|---|
| Q1 | EAS build page → Commit | `56c55b2f` on both builds |
| Q2 | EAS build page → Profile / Channel / Runtime / Version | staging / staging / 0.8.0 / 0.8.0, a new build number |
| Q3 | Android artifact | `.apk`, package `app.matchslot.mobile.staging` (`aapt dump badging` on the downloaded file) |
| Q4 | iOS artifact | `.ipa`, bundle `app.matchslot.mobile.staging`, ad-hoc profile containing the iPhone 11 |
| Q5 | Bundle scan (§3) repeated on the bundle extracted from the APK | the same verdicts; the staging database only |
| Q6 | EAS → Updates → channel `staging` | nothing new published |

## 8. Installing and identifying the build on the phones (Paul)

Both phones currently have the 0.7.0 staging app. **Install over it; do not uninstall first.** Installing over it keeps the sign-in and tests the upgrade path.

**Galaxy A17 (Android)**
1. Open the EAS Android build link I send, on the phone, and tap **Install**.
2. If asked, allow installing from the browser (Settings → Apps → Special access → Install unknown apps).
3. Open **MatchSlot Staging**. The icon is "STG" on charcoal.

**iPhone 11 (iOS)**
1. Open the EAS iOS build link I send, in Safari on the iPhone, and tap **Install**.
2. Wait for the icon to finish installing on the home screen.
3. Open **MatchSlot Staging**. If iOS says the developer is untrusted: Settings → General → VPN & Device Management → trust it.

**Identify the build on each phone:** Profile → About this app.

| Row | Must say |
|---|---|
| Version | **0.8.0** (build N), the number shown on the EAS build page |
| Runtime | **0.8.0** |
| Channel | **staging** |
| Code | **Built-in** (no update) |

The candidate itself (`56c55b2f`) is identified by the EAS build page (Q1); a built-in build does not show a commit in the app.

**Stop if any of these appears:**
- the "connection blocked" screen;
- a notification permission question;
- a Pay button at a club;
- Version 0.7.x after installing.

In any of these cases, send a screenshot and do nothing else.
