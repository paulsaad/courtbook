# Production push credentials for `app.matchslot.mobile` (Aux, 8 Dec) — procedure only, nothing executed

Rules kept:
- The existing Expo project `paulsaad/courtbook` is used. It is not created and not renamed.
- No key is generated and no private key is read.
- The APNs key is not rotated. The distribution certificate and the Sign in with Apple key are not revoked.
- Nothing is attached to the legacy CourtBook identifiers.
- Firebase project creation and private-key generation are **not repeated**: Paul has already done them.

## The question asked: is creating a production signing key (Android keystore) a prerequisite?

**No. It is one available method, not a prerequisite for the push credential.**
- Expo's FCM page: the dashboard path is Project settings → **Credentials** → Android → **Add application identifier** (or pick it) → **FCM V1 service account key** → **Add a service account key** → upload → **Save**. Only the application identifier is required. Neither a keystore nor a build is mentioned as a prerequisite.
- The CLI path (`eas credentials` → Android → `production` → Google Service Account → FCM V1 → Upload) reaches the same place through a build profile.
- The keystore (the app's signing key) is a separate credential. EAS creates or asks for one at the first `eas build` for that identifier. It signs the app; push delivery does not use it.

So the FCM key can be attached to `app.matchslot.mobile` from the dashboard without creating a keystore first. The keystore is needed later, for the store build, whether or not push is attached. **Recommendation:** do the push association by the dashboard path, and let EAS handle the keystore at the first authorized store build.

## Android: what Paul does when authorized (about 3 minutes)

1. **Open:** expo.dev → project **courtbook** (owner paulsaad) → **Project settings** → **Credentials**.
2. **Choose the identifier:** under **Android**, click **Add application identifier**, type `app.matchslot.mobile`, and save. If it is already listed, click it instead.
   *You should see:* a page for `app.matchslot.mobile` with **Service credentials** and **FCM V1 service account key**.
3. **Upload the key:** click **Add a service account key** → **Upload new key** → choose the service-account JSON file you already downloaded from Firebase → **Save**.
   *You should see:* the key listed with its client email, ending `iam.gserviceaccount.com`.
4. **Leave alone:** the `google-services.json` file variable already set in EAS, and the old CourtBook identifiers.
5. **Do not upload the JSON anywhere else.** It must not be committed. The repository's checks refuse it.

## iOS: what Paul does when authorized

The existing APNs key is reused. Expo: "a single key can be used with any number of apps", via `eas credentials` → iOS → Push Notifications → **Use an existing push key**. It is not rotated, and no new key is made.

1. **Apple side, once:** the App ID `app.matchslot.mobile` with the **Push Notifications** capability. This is checked in the Apple Developer portal under Identifiers. If the App ID exists without Push, tick **Push Notifications** and save. This changes no key.
2. **Expo side:** run `eas credentials` from `mobile/`, choose **iOS** → `production` → **Push Notifications: Manage your Apple Push Notifications Key** → **Use an existing Push Key**. Then pick the key already stored in the account; its Key ID is shown.
   *You should see:* the bundle `app.matchslot.mobile` with that Key ID.
   **Dashboard alternative (same result, no terminal):** expo.dev → project **courtbook** → **Project settings** → **Credentials** → **iOS** → identifier `app.matchslot.mobile` (add it if absent) → **Push Notifications Key** → choose the key already in the account (Key ID shown) → **Save**. The exact button labels were not verified here: if the page offers only "Upload a new key", stop. Do not upload or create a key; use the CLI path above instead.
3. **Not verified here (decide at the step):**
   - whether `eas credentials` asks for an Apple login at this point. It may, to read the App ID.
   - whether the provisioning profile must be regenerated after the capability is added. EAS regenerates profiles at the next build.

## How to check afterwards, without sending anything
- `node mobile/scripts/release-doctor.mjs` lists what the app config expects. It never prints a secret.
- Expo dashboard → Credentials → `app.matchslot.mobile` shows the FCM key and the APNs key. No test push is sent: push stays OFF until it is authorized.
