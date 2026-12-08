# Separating the staging and production Expo projects: migration plan (qualification §8, 10 Dec)

Status: plan only. **No Expo project is created or changed, no credential is touched, and nothing is built or published.** Each step below is one of Paul's actions, taken only after his decision **P-16**.

## Today

| Item | Production app | Staging app |
|---|---|---|
| Expo project | `paulsaad/courtbook`, projectId `e55084d2-…dc77f` | **the same project** |
| Application id | `app.matchslot.mobile` (iOS and Android) | `app.matchslot.mobile.staging` (`APP_VARIANT=staging`, `app.config.ts`) |
| Name, scheme, artwork | MatchSlot, `matchslot`, official artwork | MatchSlot Staging, `matchslot-staging`, the STG artwork |
| OTA (EAS Update) | channels `production`, `pilot` on that project | channel `staging` on the **same** project |
| Runtime version | policy `appVersion` | same policy |
| Push | Expo push service, tokens of that projectId | the same projectId, so the same access token can send to both apps |
| FCM (Android) | Firebase app for `app.matchslot.mobile` (`config/firebase.js` picks the file per environment; a cross-environment file stops the build) | Firebase app for `.staging` |
| APNs (iOS) | the team's APNs key, attached per bundle id in Expo credentials | the same key, attached to the `.staging` bundle id |
| Signing | Android: the upload keystore stored by EAS for `app.matchslot.mobile`. iOS: team distribution certificate, a profile per bundle id | Android: the keystore EAS holds for `.staging` (internal APK). iOS: profile for `.staging` |
| EAS environment variables | `production` environment of the project | `development` and `preview` environments of the **same** project |

**The residual (R-16, WS16).** One project means one push access token for both apps. A staging sender holding a production token row could alert a real phone (with fixed texts only). With 0135's delivery switch off on staging, nothing is sent at all (`push_off.sh` O2), and that is the control until the projects are separated.

## Target

- A **new Expo project for staging only** (proposed slug `matchslot-staging`).
  - It holds the `.staging` application ids, the `staging` channel, the staging environment variables and its own push access token, with Expo's *enhanced push security* on.
- **Production keeps `e55084d2-…`** unchanged: same projectId, channels, credentials and tokens.
- Store builds are not affected.

## Migration, in order (each step reversible until step 6)

| # | Action (Paul, in Expo or the terminal; Main or Aux prepare the change) | Risk | Back |
|---|---|---|---|
| 0 | Record the current state with read-only commands: `eas project:info`; `eas channel:list`; `eas update:list --branch staging`; `eas env:list --environment development` and `--environment preview` (names only, no values); `eas credentials` (view) for both application ids | none | — |
| 1 | Create the Expo project `matchslot-staging` under the same account (`eas init` in a throwaway checkout with the staging config, or on the website) | none: nothing points at it yet | delete the empty project |
| 2 | Code change (draft PR, Aux): `app.config.ts` sets, for `APP_VARIANT=staging` only, `extra.eas.projectId` and `updates.url` to the new project. Production values stay in `app.json`. A test pins both pairs and refuses a crossed pair (like the Firebase check) | a wrong pair would bind staging to production | revert the PR |
| 3 | Credentials on the new project, `.staging` ids only. **Android:** upload the existing `.staging` keystore (download it from the old project with `eas credentials`, then upload), so installed staging APKs can be updated in place; or accept a new keystore, which means staging testers uninstall once. **iOS:** let EAS create a profile for the `.staging` bundle id with the existing distribution certificate. **APNs:** choose "use an existing push key" (the team key). **FCM V1:** attach the staging Firebase service-account key to the new project | the keystore file must not be lost | the old project keeps its copies |
| 4 | EAS environment variables on the new project: re-create the staging names (`development` and `preview`) by hand or with `eas env:create`. Values come from the staging Supabase project and are never pasted into chat, a commit or a log | a missing variable fails the build visibly (config checks) | — |
| 5 | Build one staging app from the new project (`eas build --profile staging`), with a new `version` so the runtime version cannot match the old project's updates | — | uninstall, reinstall the old build |
| 6 | Testers install it. **Push tokens change** (new projectId), so the staging app re-registers and gets new token rows. Old rows on staging go through the dead-holder and 90-day lease rules, or are removed with a reviewed one-time staging fixture. Production push data is untouched | old staging rows linger until pruned | — |
| 7 | Old project: stop publishing to `staging` (no further `eas update --branch staging`). Optionally point the old `staging` channel at an empty branch so stale old builds fetch nothing new | an old staging build keeps working, frozen | re-point the channel |
| 8 | Production push access token: create it (robot user) only at push activation, scoped to the production project, with enhanced push security; the staging token likewise on the new project | — | revoke a token |

## Checks before and after

- **Before step 2:** confirm that the staging build's bundle and package ids differ from production's (already true).
- **After step 5:** `npx expo config --type public` for both variants. Only the staging variant may show the new projectId and update URL.
- **After step 6:** a staging device's token row on staging has the new project's format. A production token presented to staging can no longer be sent to from staging's access token: Expo refuses tokens of another project under enhanced security.

## Decisions for Paul

- **P-16a.** Separate before the store submission (recommended), or accept the residual with delivery off on staging.
- **P-16b.** Keystore: carry over the existing staging keystore (recommended: no reinstall), or start a new one (one uninstall per tester).
