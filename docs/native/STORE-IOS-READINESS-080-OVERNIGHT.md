# 0.8.0 store, credentials and iOS push readiness (Aux, overnight 7→8 Dec; WS14, WS15)

**Provenance.** Every line is one of:
- **local:** verified in this repository tonight;
- **Paul:** reported by Paul, not re-verified (no Expo or Apple access from here);
- **unverified:** not checkable without authorization;
- **blocked:** needs an action that is not authorized.

No Expo, Apple or Google credentials are available in this session, so no remote metadata was read.

## Identity and mapping (local)

| | Staging | Live |
|---|---|---|
| Android package / iOS bundle | `app.matchslot.mobile.staging` | `app.matchslot.mobile` |
| EAS profile(s) | `staging` (`APP_VARIANT=staging`, environment **development**, internal APK) | `pilot` (store, environment **production**), `production` |
| Firebase project (committed mapping) | `matchslot-staging` | `matchslot-production` |
| Firebase file variable (EAS, Secret) | `MATCHSLOT_FIREBASE_ANDROID_STAGING` (environment development). **Paul** | `MATCHSLOT_FIREBASE_ANDROID_LIVE` (environment production). **Paul** |
| OTA channel | `staging` | `pilot` / `production` |
| Expo project | `paulsaad/courtbook`, id `e55084d2-…` (local: `check-ios-push.mjs`); unchanged | same |

**Versions (local):**
- app version `0.8.0`;
- runtime policy `appVersion` (an OTA reaches only installs of 0.8.0);
- build numbers come from EAS (`appVersionSource: remote`, `autoIncrement`), so none are set in `app.json`.

**Permissions (local):**
- Android blocks fine and background location, camera, audio, media and external storage;
- notifications ask in context (Android 13 `POST_NOTIFICATIONS` at runtime);
- the only iOS usage string is location while in use ("…stays on your phone");
- encryption exemption is declared.

**Brand (local):** the icon, splash (`#002A1A`, approved splash files) and staging icon are unchanged.

**Notification icon (local, gap):**
- Nothing on the app branch configures a notification small icon; #302 is separate and not approved.
- Without one, Android draws the launcher icon's silhouette in the status bar, usually a white square.
- **The icon decision (WS10: A, B or C) must be made before push is activated on Android.** It ships only in a native build.

**Legal and support (local):** Privacy policy `${WEBSITE_URL}/privacy`, Terms `${WEBSITE_URL}/terms`, Help → mail. Account deletion is in the app (Profile).

**Release-bundle exclusions (local):** `scripts/check-release-excludes.sh` proves release bundles lack the E2E screens and probes.

## Credentials: what is done and what is not

| Item | State | Provenance |
|---|---|---|
| FCM V1 SA `matchslot-push-staging@…` ↔ `app.matchslot.mobile.staging` | associated | Paul |
| APNs key `T4VCL5CQXQ` (team-scoped, Sandbox + Production) ↔ staging bundle | associated | Paul |
| Production FCM key | uploaded to Expo; still present? | **unverified** (needs a read-only `eas credentials` listing, which needs Expo sign-in) |
| `app.matchslot.mobile` in Expo's Android credentials list | **absent** | Paul |
| Production FCM ↔ `app.matchslot.mobile` | not done | blocked |
| Production APNs ↔ `app.matchslot.mobile` | not done | blocked |
| Wrong association with `app.courtbook.mobile` | removed | Paul |

### Why the production association cannot be done yet, and the right order

Expo lists an application identifier under Credentials only once **credentials exist for it**. For Android, that is the upload keystore created on its first build or through `eas credentials`. Asking Paul to attach the FCM key to `app.matchslot.mobile` before that is impossible, so it is not asked again.

| Step | Who | Authorization | Apple sign-in |
|---|---|---|---|
| P1 | Paul approves creating **production signing credentials** for `app.matchslot.mobile` (Android upload keystore, generated and held by EAS). This is a separate decision, because the brief says no production signing without authorization. | **yes** | no |
| P2 | `eas credentials -p android -e production` → `app.matchslot.mobile` → set up the keystore (or let the first `pilot` build do it). The identifier now appears in Expo. | P1 | no |
| P3 | In the same screen: FCM V1 → **choose the already uploaded** `matchslot-push-production@…` key. Do not upload a new one. Confirm no `app.courtbook.*` entry carries it. | **yes** (external credential association) | no |
| P4 | iOS: the first `pilot` iOS build, or `eas credentials -p ios -e production`, creates or syncs the App ID `app.matchslot.mobile` with Push Notifications and Sign in with Apple. It reuses the existing distribution certificate (do not revoke it) and creates an App Store profile. | **yes** (build or credentials) | **yes** |
| P5 | Expo → iOS → `app.matchslot.mobile` → Push key: **choose** `T4VCL5CQXQ`. Do not create a new key or attach it to `app.courtbook.*`. | **yes** | no |
| P6 | Read-only check afterwards: `eas credentials` listing (screenshot) for both identifiers. Aux updates the release doctor rows from blocked to reported-by-Paul. | — | — |

Nothing here creates a new Expo project or renames the existing one.

## WS15: the next authorized iOS **staging** build: exact checklist

An APNs key association (Expo knows which key signs pushes for the bundle) is **not** the same as the app being push-capable. That also needs:
- (a) the App ID to have the Push Notifications capability;
- (b) the provisioning profile to include the `aps-environment` entitlement;
- (c) the binary to be signed with that profile.

Each is checked separately.

| # | Check | How | Expected | Provenance now |
|---|---|---|---|---|
| S1 | The build config asks for push | `node scripts/check-ios-push.mjs` (introspects `app.config.ts`) | `aps-environment` present, Sign in with Apple `["Default"]`, bundle `app.matchslot.mobile.staging`, project `paulsaad` | **local: PASS** |
| S2 | The staging App ID has the Push capability | Apple Developer → Identifiers → `app.matchslot.mobile.staging` (Paul, read-only), or EAS capability sync during S4 | Push Notifications ✓, Sign in with Apple ✓ | unverified |
| S3 | The existing ad-hoc profile includes push | Expo → Credentials → iOS → staging → profile details, or after S4 | if it predates the Push capability, it does **not**, and EAS will regenerate it in S4 | unverified (likely needs regeneration) |
| S4 | Build | `eas build -p ios --profile staging`. Paul signs in to Apple when EAS syncs capabilities. Accept "regenerate provisioning profile"; reuse the distribution certificate; keep both test phones' UDIDs | build succeeds | **blocked** (EAS build not authorized) |
| S5 | The binary's entitlements | `unzip` the .ipa; `codesign -d --entitlements :- Payload/*.app` | `aps-environment = production` (a distribution-signed ad-hoc build uses production APNs), `com.apple.developer.applesignin = [Default]` | after S4 |
| S6 | Embedded profile | `security cms -D -i Payload/*.app/embedded.mobileprovision` | `Entitlements.aps-environment = production`; both UDIDs present | after S4 |
| S7 | Expo push key for the bundle | Expo → Credentials → iOS → staging → Push key | `T4VCL5CQXQ` | Paul |
| S8 | Device registration | install; allow notifications; Profile → Notifications shows registered; `push_devices` row `platform = ios` | registered | session B |
| S9 | Delivery | one authorized test push to the iPhone 11 only | arrives in background, terminated and foreground; opens the right screen | session B (sending not authorized) |

**Sign in with Apple** stays configured: the entitlement is in S1 and S5. The key is not touched.

**Production App ID (`app.matchslot.mobile`):** created or synced at P4. It is not ready until then (unverified).

iOS push is **not operational** until S9 passes on the physical iPhone.
