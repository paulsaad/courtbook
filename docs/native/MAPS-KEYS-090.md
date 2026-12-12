> **Superseded on 13 Dec** by the free map (`MAP-FREE-090.md`): no Google Cloud project, billing account, key or EAS variable is needed. This file only documents the preserved Google/Apple implementation (#436/#443).

# MatchSlot 0.9.0: Android Google Maps keys (staging and production), instructions for Paul

Aux, 12 Dec. **Nothing here has been done.** Paul creates the keys. This file contains no key and no signing secret.
- iOS needs no key: it uses Apple Maps.
- Android shows the list only until a key is present in the build.

## What the app expects

| | Staging app | Production app (store, pilot, preview) |
|---|---|---|
| Android package | `app.matchslot.mobile.staging` | `app.matchslot.mobile` |
| EAS build profiles | `staging` (EAS environment **development**) | `production` and `pilot` (EAS environment **production**), `preview` (EAS environment **preview**) |
| EAS variable | `MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY` | same name |
| Key | **staging key** | **production key** |

**How the app reads the key** (`mobile/config/mapsKey.js`, `app.config.ts`):
- The key must look like `AIza` followed by 35 characters. A malformed value **stops an EAS build**.
- Without a key, the build has no map and no key, and the app shows the list.
- The key goes into the Android manifest only. The app's public configuration carries only `extra.androidMap: true`.
- The key changes the native fingerprint, so an update can never switch the map on for a build made without a key.

## The signing SHA-1 fingerprints you need

A SHA-1 certificate fingerprint is public (it identifies a certificate, not a secret). Do not copy any keystore,
password or private key anywhere.

| Key | Fingerprints to allow | Where to read them |
|---|---|---|
| Staging | the staging app's EAS keystore SHA-1 | Terminal in the repository's `mobile` folder: `npx eas-cli credentials -p android`, choose the **staging** build profile, then read **SHA1 Fingerprint** under "Keystore". Or expo.dev → project → Credentials → Android → `app.matchslot.mobile.staging` |
| Production | (a) the live app's EAS keystore SHA-1 (used by `preview` and internal installs), and (b) the **App signing key certificate** SHA-1 from Google Play | (a) same command, choose **production** (or expo.dev → Credentials → `app.matchslot.mobile`). (b) Play Console → MatchSlot → Test and release → App integrity → App signing → "App signing key certificate" → SHA-1 |

Play re-signs store installs with (b). Without (b), the map stays blank on installs from the Play Store.

## Steps (Google Cloud Console)

Do these once per key, first **staging**, then **production**:
1. **Create a project.** console.cloud.google.com → project picker → New project, named `matchslot-maps-staging` (then
   `matchslot-maps-production`). Two projects keep the quotas and the billing alerts apart.
2. **Billing.** Billing → link a billing account. Map loads by the Android Maps SDK cost nothing, but Google requires a
   billing account.
   - Budgets & alerts → create a budget of **$1** with alerts at 50%, 90% and 100%.
3. **Enable the API.** APIs & Services → Library → **Maps SDK for Android** → Enable. **Enable nothing else**: no
   Places, Geocoding, Directions or Maps JavaScript API.
4. **Create the key.** APIs & Services → Credentials → Create credentials → API key, then **Edit API key**:
   - **Name:** `matchslot-android-staging` (or `matchslot-android-production`).
   - **Application restrictions:** *Android apps*, then Add, entering the package name and SHA-1 from the table:
     - staging: `app.matchslot.mobile.staging` + its SHA-1;
     - production: `app.matchslot.mobile` + SHA-1 (a), and `app.matchslot.mobile` + SHA-1 (b).
   - **API restrictions:** *Restrict key*, and tick **Maps SDK for Android** only.
   - Save. Google may take up to 5 minutes to apply restrictions.
5. **Put the key in EAS** as a secret, never in the repository. expo.dev → MatchSlot project → Environment variables →
   Add variable:
   - **Name:** `MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY`.
   - **Value:** the key (paste it; never send it in chat or in an email).
   - **Visibility:** **Sensitive** (readable by builds, hidden in the dashboard). Not "Secret": Expo documents that
     secret variables are not available while EAS CLI resolves the build configuration, so `app.config.ts` would not
     see the key and the build would have no map.
   - **Environments:**
     - staging key → **development** only (the `staging` profile builds with that environment);
     - production key → **production** and **preview**.
6. **Check what you see.** The Environment variables page lists the name three times (development, preview,
   production), with the value hidden.

## Checked against the repository (13 Dec, candidate p4)

| Fact | Where | Consequence |
|---|---|---|
| The `staging` build profile uses EAS environment **development** with `APP_VARIANT=staging` | `mobile/eas.json` | The staging key goes in **development** |
| The `development` profile (a live-package development client) **also** uses environment development | `mobile/eas.json` | It would receive the staging key, which is restricted to the staging package, so its map stays blank. That is harmless: such builds are not used for acceptance. Use the `staging` build for map rows |
| `preview` uses environment **preview**; `production` and `pilot` use **production** | `mobile/eas.json` | The production key goes in both preview and production |
| The key is part of the native fingerprint | `app.config.ts` `withMapsKey` | A keyed build and a keyless build have different fingerprints. Updates can never cross between them |
| **Fixed in p4:** the Mobile update workflow's two fingerprint gates now read the key from the EAS environment (`.github/scripts/maps-key.sh`, masked, never printed) before computing the fingerprint | `mobile-update.yml`, test `maps-key.test.sh` (6 checks + a negative control) | Without this, every update to a keyed build would have been refused, because GitHub computed a keyless fingerprint |
| `eas env:pull` writes plaintext and **sensitive** values, and leaves **secret** ones out | `eas-app-env.sh` (comment), Expo documentation | A **second reason for "Sensitive"**: with "Secret", the update gates could not see the key either |

## Afterwards (each needs its own authorization)

- **A new native build is required** for each app. An update cannot add the key. Each build's fingerprint will differ
  from a keyless build's.
- **Play Data safety:** add what the Maps SDK collects (`MAP-090.md` §7, M2) before a store release with the key.
- **If a key leaks:** Credentials → Regenerate key. Then update the EAS variable and make a new build. The old key stops
  working at once on every installed build, which then shows a blank map: the list stays available, and the 15-second
  fallback shows the list.

## Checks Aux will run once a build exists (device rows MAP-1 to MAP-7)

- **Staging build on the A17:** the map shows streets.
- **A production key in a staging build:** fails restriction, so the map stays blank. Expected: the list after 15 s.
- **A keyless build:** no Map toggle.
