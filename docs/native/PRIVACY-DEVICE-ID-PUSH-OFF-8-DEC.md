# Device ID disclosure for a push-OFF 0.8.0 binary: recommendation (Aux, 8 Dec)

Nothing external was edited. This is the recommendation for Paul and for the store answers.

## What the 0.8.0 core binary actually sends (push OFF, `app/080-p0h`)

| Identifier | Sent where | Linked to the account? | When |
|---|---|---|---|
| **EAS Update client ID** (`EAS-Client-ID`, random per installation) | Expo, on every update check | **No** (Expo does not tie it to an account; we never send it to our backend) | always (expo-updates is in the build) |
| Sentry native installation ID | Sentry, with a crash report | No (no account, name, email or IP in reports: `lib/crash.ts` scrubber) | only when a crash is reported |
| Push installation ID + Expo push token | MatchSlot (`push_devices.profile_id`) and Expo/APNs/FCM | **Yes** | **never while push is OFF.** The app does not fetch a token or register (`lib/push/switch.ts`, `pushOff.test`). The server also refuses delivery and challenges (0135 `push_delivery`). It still accepts a registration from a modified client: PO-f, proposed to Main to refuse. |
| Push installation ID kept on the phone (SecureStore) | nowhere while OFF | n/a | a stored binding from an earlier build is retired at launch (forget with its own secret), then nothing is sent |

**Retention:**
- After **logout**: the device keeps only the push installation ID (never sent while OFF). Per-account records stay on the phone, readable only by that account.
- After **deletion**:
  - the server removes push rows (`push_forget_closing`);
  - the phone removes the account's own records (`lib/forgetOnPhone.ts`, new today);
  - Sentry and Expo IDs were never linked.

## The rules (checked today)
- **Apple.** Device ID covers "the device's advertising identifier, or other device-level ID". The answers must stay accurate. They can be updated at any time in App Store Connect, without an app update. The privacy manifest, by contrast, ships inside the binary.
- **Expo's own guidance for expo-updates.** Declare Device ID (the client ID). It is **not linked** because it is random and Expo does not tie it to other datasets, **unless your app sends it to your own backend with an account**. Google lists installation identifiers under "Device or other IDs": collected, not shared (Expo is a service provider), for App functionality and Analytics.
- **Google.** Every app on closed, open or production tracks must complete the form. Internal testing is exempt. Responses must be kept accurate and up to date.

## Recommendation (precise)
1. **Declare what the push-OFF binary does, not what a later version may do.** A broader declaration now does not authorize later collection; activation changes what is collected and must be disclosed when it happens.

| Answer | Today | Change to | Why |
|---|---|---|---|
| Apple, Device ID collected | Yes | Yes | client ID, Sentry |
| Apple, linked to the user | Yes (`app.json`, #365 / #369) | **No** | nothing account-linked while push is OFF |
| Apple, purposes | App Functionality only | **App Functionality + Analytics** | Expo's classification of the client ID |
| Google, Device or other IDs | collected | collected | not shared; App functionality + Analytics |

2. **The `app.json` privacy manifest follows the same answer.** For the push-OFF store binary: `NSPrivacyCollectedDataTypeDeviceID` with `Linked: false` and purposes App Functionality + Analytics.
   - This reverts 869f94c0 *for this binary only*. That change was correct for a push-ON build.
   - It is Main's file in #369 and covered by his test (`privacyManifest.test.ts`), so **it is not changed here without Paul's decision and Main's agreement.**
3. **Turning push on is a disclosed, reviewed release, never a silent switch:**
   - a new native build whose manifest says Linked = Yes;
   - App Store Connect and Play answers updated **before** that build is released;
   - store review.
   
   The app's push switch is a build-time value. Policy: it is never turned on by an OTA update alone.
4. **Add the expo-updates client ID to `docs/m5/store-package.md`.** It is missing today; the doc names only the Sentry and push identifiers. That is Main's document; this is a proposal for him.

## Decision for Paul
Choose one:
- **(a) accurate now (recommended):** "not linked" for the push-OFF binary, and update both store forms when push is activated (with a new build);
- **(b) broader now:** keep "linked". It is allowed to over-declare, but the label then says something the app does not do, and activation still needs its own disclosure check.
