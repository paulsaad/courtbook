# Separating staging and production Expo projects: consequences (Aux, 8 Dec), investigation only

Nothing was created or changed: no Expo project, signing key or credential association.

## Today (read from the repository)
- **One Expo project:** owner `paulsaad`, slug `courtbook`, id `e55084d2-3e65-4c58-aa2e-5529dcafc77f` (`app.json` `extra.eas.projectId`). Update URL: `https://u.expo.dev/e55084d2-…`. Runtime version policy: `appVersion`.
- **Two apps** built from it:
  - **live:** `app.matchslot.mobile`, profiles `production` and `pilot`, EAS environment `production`;
  - **staging:** `app.matchslot.mobile.staging`, profile `staging` (`APP_VARIANT=staging`), EAS environment `development`.
- **Channels:** development, preview, production, staging, pilot.
- **Firebase client files:** one per app, as EAS file variables (`MATCHSLOT_FIREBASE_ANDROID_STAGING` / `_LIVE`). Each app reads only its own variable (`config/firebase.js`).

## Recommendation
**Keep production on the existing project `e55084d2`.** If a split is made, move **staging** to a new project.
- Every installed build carries its project's update URL. Moving production would leave installed live builds unable to receive updates, and would orphan its update history.
- Staging installations are few (test phones) and are reinstalled anyway.
- Creating the new staging project is an external action that needs Paul's authorization. It is not done here.

## Consequences of moving staging to a new project, item by item

| Item | Consequence | Action at the time |
|---|---|---|
| Existing staging installations | They keep the old update URL. They can no longer receive staging updates once staging updates are published to the new project. | Reinstall the staging build on the A17 and iPhone 11 from the first build of the new project. |
| Expo project identity | `app.config.ts` must set `extra.eas.projectId` and `updates.url` for `APP_VARIANT=staging`. Production keeps the `app.json` values. | One code change, with a test that each variant carries its own project id and URL. |
| OTA channels | Channels are per project. `staging` moves to the new project; `production` and `pilot` stay. | Re-create the `staging` channel and branch in the new project. |
| Runtime versions | No change (`appVersion`). An update reaches only builds of the same project and runtime. | None. |
| EAS environment variables | Per project. The staging Firebase file variable (and any `EXPO_PUBLIC_*`) must exist in the new project. The live ones stay. | Re-enter the staging variables in the new project. Never copy the live ones. |
| Signing credentials | Per application identifier within a project. The staging keystore and iOS profile would be generated or uploaded in the new project. Production's are untouched. | Decide at the time: let EAS generate staging credentials, or move them (`eas credentials` download/upload). |
| Firebase (FCM V1 key) | Associated per application identifier. Staging's key would be attached in the new project. The live association stays. | Dashboard steps as in `PRODUCTION-CREDENTIALS-PROCEDURE-8-DEC.md`, in the new project. |
| APNs key | The same Apple key can serve both ("a single key can be used with any number of apps"). Assign the existing key in the new project. | No new key and no rotation. |
| Push token isolation | Expo push tokens are minted per project id (`getExpoPushTokenAsync({projectId})`). After a split, a staging token cannot be confused with a live one at Expo. Today both apps share one project, so isolation rests on the two databases (staging tokens live only in staging) and the per-app Firebase and APNs association. | A split strengthens isolation. Not required for 0.8.0 core: push is OFF. |
| Store submission | Production only, from the existing project. Unaffected. | None. |

## For 0.8.0 core
No split is needed: push is OFF, and the store build comes from the existing project. A split, if Main and Paul want one, should happen **before push is activated on staging**. The order:
1. Paul authorizes creating the staging project.
2. Change the config for the staging variant.
3. Set the staging variables and credentials in the new project.
4. Build and reinstall staging.
5. Only then activate staging push.
