# Expo project separation: app-side addendum to Main's plan (Aux, 8 Dec)

Main's `docs/native/EXPO-SEPARATION-PLAN-10DEC.md` (#369) has the steps and decisions P-16a/P-16b. I agree with it. Below are the app-side answers to the open questions, and the prepared code change for step 2. Nothing external was done.

**Prepared code (separate draft branch `app/080-expo-split`, not in the core candidate).**
- `app.config.ts` moves **only** the staging variant to a new project, when `MATCHSLOT_STAGING_EAS_PROJECT_ID` is set. It sets the project id and the update URL together.
- It refuses three cases: the id set on a production build, the production id given as staging's, and a malformed id.
- With the variable unset (today), nothing changes. Tests: `expoProjectSplit.test.ts`, 3.

| Question | Answer |
|---|---|
| Can the new staging app keep `app.matchslot.mobile.staging` on both platforms? | **Yes.** Application ids are not owned by an Expo project. **iOS:** the bundle id belongs to the Apple team; a profile for it is created under the new project with the same distribution certificate, so no reinstall is needed. **Android:** an installed APK updates in place only with the **same signing key**. Carry the existing staging keystore over (P-16b, recommended); otherwise every tester uninstalls once. |
| Production identity, signing, Firebase, APNs | Untouched. Production stays on `e55084d2`, with its keystore, Firebase project and APNs key attachment. The APNs team key is *attached* to the staging bundle in the new project, not re-created. |
| OTA channels and update evidence | The old project keeps every published update and its history (evidence preserved). The new project starts with an empty `staging` channel. Old staging builds keep the old update URL. Stop publishing to the old `staging` branch, so they freeze on their last update. |
| Runtime versions | Policy `appVersion`, unchanged. Give the first new-project build a new version, so no update from either project can reach the other's builds (they already differ by URL; the new version is belt and braces). |
| Build profiles | Unchanged names. `staging` builds from the new project once the variable is set in the new project's environment. `production` and `pilot` are unaffected. |
| EAS environment variables | Per project. Re-create the staging names in the new project. The Firebase file variable `MATCHSLOT_FIREBASE_ANDROID_STAGING` must be uploaded there. Production variables are never copied. |
| Expo access tokens | A personal token works across the account's projects. The **sender** must use a **robot token scoped to one project**, with enhanced push security, so staging's sender cannot send to production tokens (Main's step 8). |
| Push token invalidation | Tokens are minted per project id. A rebuilt staging app gets new tokens and registers again. Old staging token rows age out under 0135's rules. Production rows are untouched. Push is OFF meanwhile, so nothing is delivered either way. |
| Supabase configuration | Unchanged and per environment: the staging app still talks to staging Supabase (`EXPO_PUBLIC_SUPABASE_URL` from the staging environment variables). The bundle-to-database check (`variant.ts`) still applies. |
| Old staging builds | Keep working, frozen. They can be uninstalled after the new build is accepted. |
| Recovery | Until Main's step 6 everything is reversible: unset the variable and staging builds from the old project again. The old project keeps its credentials. |

**What needs Paul, in order:**
1. Decide P-16a and P-16b.
2. Create the new project (Expo website or `eas init`).
3. Download the staging keystore from the old project and upload it to the new one (`eas credentials`).
4. Attach the existing APNs key and the staging FCM key.
5. Set the staging environment variables in the new project, plus `MATCHSLOT_STAGING_EAS_PROJECT_ID` = the new id.
6. Merge the prepared branch.
7. Run one staging build.
8. Reinstall on both phones.

Each of these is an external action that needs his explicit go-ahead.
