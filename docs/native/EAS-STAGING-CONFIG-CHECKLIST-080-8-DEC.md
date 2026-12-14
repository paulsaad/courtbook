# EAS staging build of candidate 7: exact configuration checklist (Aux, 8 Dec evening)

For the build that follows an authorized cut. Nothing here is done yet; each line says who checks it and what must be
seen. Every value named here is read by the app from the build environment (`lib/`, `app.config.ts`,
`config/firebase.js`); nothing else is read.

## A. Before the build (Paul, in expo.dev → project `courtbook` (`e55084d2…`) → Environment variables → **development**)

The staging profile builds in the EAS environment `development` (`eas.json` → `staging`). Look only at that environment.

| # | Variable | Must be | Why |
|---|---|---|---|
| A1 | `EXPO_PUBLIC_SUPABASE_URL` | the **staging** Supabase URL | the app refuses a URL that is not its variant's (`lib/variant.ts`, "connection blocked" screen) |
| A2 | `EXPO_PUBLIC_SUPABASE_ANON_KEY` | the staging **anon** key (public) | never a service-role key (the release check fails on one) |
| A3 | `MATCHSLOT_FIREBASE_ANDROID_STAGING` | **file** variable, secret, the `matchslot-staging` google-services.json for `app.matchslot.mobile.staging` | the Android build refuses another project, package, or a service-account key |
| A4 | `EXPO_PUBLIC_SENTRY_DSN` | the staging DSN, or absent (no crash reports) | crash reports only; no user, no IP |
| A5 | `EXPO_PUBLIC_PUSH` | **absent** | push OFF (release check fails if any profile, env file or workflow sets it) |
| A6 | `EXPO_PUBLIC_FEE_PAYMENTS` | **absent** | in-app payment OFF ("Reserve on the website" at fee clubs) |
| A7 | `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS` | **absent** | no payment page is ever opened |
| A8 | `EXPO_PUBLIC_APPLE_DELETION`, `EXPO_PUBLIC_APPLE_TOKEN_CAPTURE` | as they were for the 0.7.0 staging build (Paul's earlier decision); unchanged | iOS deletion path; not part of 0.8.0 |
| A9 | `EXPO_PUBLIC_E2E`, `EXPO_PUBLIC_PAYMENT_DEV_SERVER` | **absent** | emulator-test and local-payment-server switches only |
| A10 | `MATCHSLOT_STAGING_EAS_PROJECT_ID` | **absent** | the staging Expo split (#370) is not part of this build |

Paul sends one screenshot of the development environment's variable list (names only; values hidden).

## B. The build itself (Aux, only after the build authorization)

| # | Check | Expected |
|---|---|---|
| B1 | working tree | exactly the cut commit; `node scripts/release-manifest.mjs verify release/manifest-080-c7.json --profile staging --backend-contract <backend sha>` → `PASS this is the reviewed candidate` |
| B2 | command | `eas build --profile staging --platform all` from `mobile/` |
| B3 | identity | `app.matchslot.mobile.staging`, name "MatchSlot Staging", scheme `matchslot-staging`, version **0.8.0**, runtime **0.8.0**, channel `staging` |
| B4 | no OTA | nothing published to any channel; the build carries its own bundle |
| B5 | artifact check | `bash scripts/check-release-excludes.sh` on the built bundles: no key, no service-role JWT, push OFF |
| B6 | distribution | internal: Android APK link, iOS ad-hoc link for the registered iPhone 11 |

## C. Database the build talks to (Main, after his own authorization)
Staging Supabase at #374's 0123–0135 (0135 sha256 `6dde2a6eceffd4bf`), `push_delivery = 'off'`, the legacy door as
Main's register says; Main's postcheck PASS. Then the fixture request in `DEVICE-SESSIONS-CORE-080.md`.

## D. On the phones, first launch (Paul)
- The app opens on the staging data (synthetic clubs), no "connection blocked" screen.
- No notification permission question at any time; Profile has no Notifications row.
- Fee clubs say "Reserve on the website"; no Pay button anywhere.
If any of these differs: stop and send a screenshot.
