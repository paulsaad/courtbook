# Staging Expo project split: final minimal plan (Aux, 8 Dec afternoon)

Separate from 0.8.0 core (push OFF; the store build comes from the existing project). Nothing here has been executed.
Recommendation unchanged: **production stays on `e55084d2-3e65-4c58-aa2e-5529dcafc77f`**; only staging moves. Code is
ready and inactive in #370 (`app.config.ts` uses a staging project only when `MATCHSLOT_STAGING_EAS_PROJECT_ID` is set,
and refuses a staging id with a production variant or the reverse).

Do it **before staging push is activated**, never during a staging test campaign.

| # | Step | Exact action | Who |
|---|---|---|---|
| 1 | Authorize | Paul says "create the staging Expo project". | **Paul** |
| 2 | New project identity | expo.dev → account `paulsaad` → Create project, slug `matchslot-staging`. Copy its project ID. | **Paul** (account owner) |
| 3 | Point staging at it | In EAS (staging environment only) set `MATCHSLOT_STAGING_EAS_PROJECT_ID=<id>`. Production variables untouched. | **Paul** (dashboard), developer gives the exact name |
| 4 | App identifiers | Unchanged: staging `app.matchslot.mobile.staging`, live `app.matchslot.mobile`. Nothing to register again in the stores. | — |
| 5 | Signing credentials | In the NEW project: `eas credentials` → Android `app.matchslot.mobile.staging` → upload the existing staging keystore (downloaded from the old project), or let EAS generate one (then staging must be uninstalled and reinstalled). iOS: let EAS reuse the Apple team's distribution certificate; a new ad-hoc/development profile for the staging bundle. Production credentials are not touched. | **Paul** (Apple/Google sign-in), developer prepares the commands |
| 6 | Firebase client config | Re-create the EAS **file** variable `MATCHSLOT_FIREBASE_ANDROID_STAGING` in the new project (staging environment), from the same `matchslot-staging` Firebase file. Never the live file (`config/firebase.js` refuses it). | **Paul** (upload), developer verifies with `firebaseConfig.test` |
| 7 | FCM and APNs | New project → Credentials → staging Android: attach the staging FCM V1 service-account key; staging iOS: assign the EXISTING APNs key (one key serves many apps; no rotation, no new key). | **Paul** |
| 8 | Other variables | Copy only the staging `EXPO_PUBLIC_*` values (Supabase staging URL and anon key, Sentry DSN if used). `EXPO_PUBLIC_PUSH` stays unset until push is authorized. | **Paul**, developer lists them |
| 9 | Build profiles | `eas.json` unchanged (profile `staging`, channel `staging`, `APP_VARIANT=staging`). | — |
| 10 | OTA channel | Create channel `staging` → branch `staging` in the new project. | developer (with access) or Paul |
| 11 | Runtime version | Unchanged (`appVersion`). An update reaches only builds of the same project AND runtime. | — |
| 12 | Supabase endpoints | Unchanged: staging still talks only to the staging Supabase project; live to live. | — |
| 13 | First build | `eas build --profile staging` from the new project (needs Paul's build authorization). | developer, **Paul authorizes** |
| 14 | Existing staging installs | They keep the OLD update URL and stop receiving staging updates. Uninstall and install the new staging build on the A17 and iPhone 11. | **Paul** (phones) |
| 15 | Tokens | Push tokens are per project: the old staging tokens become invalid at Expo. With push OFF nothing changes. When staging push is later turned on, each phone registers its new token on launch; old staging rows stop (`device_not_registered`) or lapse (30-day lease). No production token is affected. | automatic |
| 16 | Verify | Staging build shows the staging variant; update check reaches the new project; live builds still update from `e55084d2`. | developer + Paul |

Rollback: unset `MATCHSLOT_STAGING_EAS_PROJECT_ID`; staging builds again from the old project (credentials there are
left untouched until step 16 passes).
