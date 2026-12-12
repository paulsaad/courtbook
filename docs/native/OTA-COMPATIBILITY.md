# What each kind of change needs: OTA, native rebuild, config, migration, server (I38; 7 Dec 2026, Aux)

**Rules in force:**
- The runtime policy is `appVersion`, so 0.8.0 phones only take 0.8.0 updates.
- The fingerprint gate refuses an OTA whose native fingerprint differs from the installed build.
- OTA 2 (`7025b722`) and 0.7.0 stay frozen.
- 0.8.0 is a **new runtime**, so it needs a new install; 0.7.0 phones cannot receive it as an OTA.

## By area (all reviewed against the 0.8.0 config)

| Area | Lives in | Change needs |
|---|---|---|
| Push capability (expo-notifications plugin, iOS `aps-environment`, Android `POST_NOTIFICATIONS`, channels) | config plugins → native projects | **native rebuild** |
| Android Firebase file (`google-services.json`) | EAS file variable, read at prebuild | **native rebuild** (and external config) |
| Notification icon | native resource | **native rebuild**; also needs approval (inactive) |
| Permissions and their sentences (camera roll, notifications) | `app.json` plugins and infoPlist | **native rebuild** |
| Auth plugins (Apple sign-in, Google redirect scheme) | config plugins | **native rebuild** |
| Image picker behaviour (crop, size, quality) | JS (`lib/photoPicker.ts`) | **OTA**, if no plugin option changes |
| URL schemes and deep links (`matchslot`, `matchslot-staging`, legacy `courtbook*`) | `app.config.ts` | **native rebuild** for schemes; **OTA** for in-app routes |
| Privacy manifest (`privacyManifests`) | `app.json` → iOS build | **native rebuild** (#320) plus a store form update |
| Runtime version | `app.json` version (policy `appVersion`) | a new version means a **new runtime**, so a store install |
| Feature switches `EXPO_PUBLIC_*` | inlined at bundle time | **OTA** (a new bundle), but only in the profile's EAS environment; store profiles refuse test switches (doctor) |
| Screens, wording, queries, client logic | JS | **OTA** (fingerprint unchanged) |
| Server functions and contracts | Main's migrations | **database migration** (Main, authorized separately); the app must keep working before and after (capability detection) |
| Website routes (payments, photos, account deletion) | Next.js | **server deployment** (Main, D-steps) |

## The 7 Dec branches, classified

| Branch / PR | Kind | Server dependency |
|---|---|---|
| `app/080-routes` (Notifications offline state, audit script) | JS → OTA-able on 0.8.0 | none |
| `app/080-slots-contract` (one club's slots) | JS → OTA-able | **works without** Main's `p_club`: it detects the parameter and falls back to the name narrowing |
| #317 perf (batch prices, narrowing, duplicate reads) | JS → OTA-able | **works without** `quote_prices` (falls back to per-tile pricing) |
| #322 chat keyboard | JS → OTA-able | none |
| #320 privacy (DeviceID linked) | **native** (privacy manifest) | none; store forms are Paul's step |
| `app/080-payments` (harness, prototype off) | tests and JS (off) | Main's simulator for database-level journeys |
| `app/080-notify-audit` | tests and docs | none |
| #305 doctor / identity checks | tooling | none |

**Never recommended as an OTA:**
- anything in the native rows above;
- an update built on a different runtime;
- an update that switches remote push or photo uploads on.

Switching those on is a separate, authorized server or config step.
