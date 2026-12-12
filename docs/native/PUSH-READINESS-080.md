# 0.8.0 push readiness: Firebase, APNs, token lifecycle, acceptance (Aux, 7 Dec; WS3–WS7)

> **13 Dec: the 0.8.0 fixture accounts and clubs no longer exist.** They were removed by Staging database runs
> #355, #356, #358 and #359: 5 accounts, 2 clubs, 16 bookings and 8 games. Do not sign in to any of them. Any step
> below that needs a fixture account is historical. The current 0.8.0 status is in `DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md` (§ 13 Dec status).


Everything below was verified locally or reported by Paul, as marked. Nothing was built, sent, uploaded or associated by Aux. No credential contents were read.

## 1. Firebase (WS3)

| Item | State | Provenance |
|---|---|---|
| `mobile/config/firebase-projects.json` | `staging: matchslot-staging`, `live: matchslot-production` | verified local (committed, tested) |
| Staging file `MATCHSLOT_FIREBASE_ANDROID_STAGING` (EAS, development, Secret) | present | reported by Paul |
| FCM V1 SA `matchslot-push-staging@…` ↔ `app.matchslot.mobile.staging` | associated | reported by Paul; to verify in Expo before session B |
| Live file `MATCHSLOT_FIREBASE_ANDROID_LIVE` (production, Secret) | present | reported by Paul |
| FCM V1 SA `matchslot-push-production@…` ↔ `app.matchslot.mobile` | **not associated** (it was wrongly attached to `app.courtbook.mobile`, then removed) | blocked |

The build-time validation in `config/firebase.js` is unchanged and was reviewed. It refuses a build when:
- the JSON is malformed or has more than one client;
- the package or the project differs from the profile's;
- the staging file is used for live, or the reverse;
- the file is a service-account key;
- the file is inside the repo;
- the variable does not match the profile or variant.

New tests:
- `firebaseConfig.test.ts` (25): committed mapping; cross files refused by package and by project; legacy `app.courtbook.mobile` refused; a renamed file and a service-account key refused.
- `noCredentials.test.ts`: no PEM or service-account content tracked, no google-services, plist or .p8 files tracked, and `.gitignore` coverage.

OTA does not carry native Firebase. The runtime policy is appVersion, and the update workflow refuses a fingerprint no installed build has.

**Production association procedure (Paul, when authorized).** In Expo → project `paulsaad/courtbook` → Credentials → Android → `app.matchslot.mobile`:
1. Add the application identifier if it is absent.
2. FCM V1 → choose the already-uploaded `matchslot-push-production@…` key. Do not upload a new key.
3. Confirm that the key is **not** attached to any `app.courtbook.*` identifier.
4. Tell Aux. The release doctor then moves `fcm-v1-production` from blocked to reported-by-Paul. It moves to verified only with an `eas credentials` read-only listing.

## 2. APNs and iOS signing (WS4)

**Checked locally by `scripts/check-ios-push.mjs`** (introspection of both variants; all PASS):
- bundle IDs `app.matchslot.mobile` and `app.matchslot.mobile.staging`; no `courtbook`;
- entitlements `aps-environment` and `com.apple.developer.applesignin: ["Default"]`;
- Expo project `paulsaad`, id `e55084d2-…`.

`aps-environment` is `development` in the generated entitlements. Xcode writes `production` into distribution archives (ad-hoc, TestFlight, App Store), so one source value serves all three.

**Key `T4VCL5CQXQ`.**
- It is team-scoped and covers Sandbox and Production. It can sign pushes for **every** bundle in the team, CourtBook's included.
- Mixing is prevented by the **topic**, not the key: the bundle ID of each build and the Expo push credentials per bundle.
- Staging/live separation therefore rests on:
  1. separate bundle IDs;
  2. separate Expo credential entries;
  3. the server sending only to tokens registered by that environment's database (staging and live are separate Supabase projects).
- Do not rotate the key now.

**Provisioning.** Adding the Push capability means the profile must include it. On the next `eas build` for iOS:
- EAS syncs capabilities and may regenerate the ad-hoc or App Store profile. This step is interactive: Paul signs in to Apple.
- Ad-hoc profiles must include both test phones' UDIDs.
- Regeneration does not revoke the distribution certificate or the Sign in with Apple key. Do not revoke either.

**Production association (Paul, when authorized).** In Expo → Credentials → iOS → `app.matchslot.mobile` → Push Notifications, choose the existing key `T4VCL5CQXQ`. Do not upload a new key, and do not attach it to `app.courtbook.*`.

## 3. Token lifecycle against Main's 0124/0131 text in #355 (WS6)

**Local, stage `080i7`, native-db harness: 32 PASS, 0 FAIL, 1 EXPECTED.**

Proven:
- a second account cannot take an installation without its secret (`installation_bound`), nor with a guessed secret;
- forgetting needs the exact secret (`stale` otherwise);
- A's late forget leaves B's takeover untouched;
- preferences are per account.

New (WS6): account B claimed A's Expo token from B's own installation five times. Each time:
- A's binding (owner, secret, binding id) was unchanged;
- A's queued notices were dropped (they never reach the token's new holder);
- exactly one live row per token;
- A's next heartbeat restored A and paused B.

**Residual** (reported to Main on #350; not a contract failure): after a claim, A gets no push on that phone until A next launches or foregrounds the app, and B's own notices reach that device. The token is not treated as identity anywhere in the app: taps check `p` against the signed-in id (O7).

## 4. UI regressions (WS7)

- **Already covered:** Home Bell and Messages split, independent counts, badges, mark-read only for what is visible. Tests: `homeActivityBell`, `notificationIndicator`, `chatMarkRead`, `readRulesIntegration`, `pushTray`, `pushTaps`.
- **Recheck "marked read before visible":** `readRulesIntegration` passes in the 080i7 run.
- **Notification icon #302:** the same file is on `app/080-p0d` (sha 4dd0c4c3, 96×96, white on transparent, a valid Android monochrome icon).
  - Comparison: `docs/native/img/notification-icon-comparison-302.png`.
  - Finding for Paul's decision: at the real status-bar size (24 px) the detailed emblem reads as a blob. A simpler silhouette may be clearer.
  - **Not approved.**

## 5. Push acceptance (WS5): what is automated and what only a phone can show

**Automated, synthetic** (unit tests; no sending):
- payload parsing, including Android string data;
- routing: chat → chat, booking kinds → booking, join → game, unknown → Bell;
- another account or nobody signed in → Home, showing nothing;
- taps only navigate (no RPC, nothing marked);
- one navigation per response (cold start plus listener);
- foreground banners suppressed for the chat or game on screen;
- receiving marks nothing read;
- badge generations ordered across sign-out and switch;
- tray clears by revision;
- registration, heartbeat, rotation, forget offline and retry;
- `installation_bound` handling;
- deleted resources open their own "not available" state.

**Device only (session B)** — the plan, by row:

| ID | Check | Expected |
|---|---|---|
| P-1 | First launch, Android 13+ and iOS: permission prompt only after sign-in, from the app's own explanation | one prompt; Deny leaves the app usable (N-8) |
| P-2 | Android channels | the named channels exist; importance as designed |
| P-3 | Icon in the status bar and the shade | the #302 icon (decision pending), tinted by the system |
| P-4 | Foreground / background / terminated × chat, join, booking | the right screen; no banner for the chat already open |
| P-5 | Cold start from a tap, then reopen the app later | no second navigation to the old tap |
| P-6 | Signed out, then a push for that account | Home; nothing of it shown |
| P-7 | Account switched (Alpha → Charlie), then Alpha's push | Home; nothing of Alpha's |
| P-8 | A push for a deleted game or booking | its "not available" state |
| P-9 | The same notice twice (revision 1, then 2) | one entry, the newest |
| P-10 | Reinstall: old token, then a new token | the old one stops after the first heartbeat; one live registration |
| P-11 | Airplane mode, then a push, then reconnect | delivered or replaced by the next sync; counts correct |
| P-12 | Preferences: Messages off | no message pushes; the Bell still counts |
| P-13 | Read on the A17 while the iPhone shows it | the iPhone's notification clears at the next sync |
| P-14 | Staging build vs a production push | never received (separate bundles and credentials) |
| P-15 | Delete account on a spare | the registration is removed; no further pushes |
| P-16 | Receiving a push, not tapping it | the Bell count stays unread |
