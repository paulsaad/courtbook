# Operating-system push notifications: implementation plan (5 Dec; nothing built)

**Status:**
- **Public-launch requirement.** It does **not** block or delay the corrective 0.7.0 OTA.
- The in-app Activity bell (0115 + Aux's #265) is the pilot deliverable.
- Push needs native modules, so it ships in a **new build** of both apps, never an OTA.

## 1. What already exists
- **Notices:** the `notifications` table, one row per notice, written by the database.
- **Push wording:** `push_text(id)` (0072) and `push_text_booking(id)` (0115). Fixed texts built from the kind, never message content.
- **Destinations:** the app's routing (chat → chat, game → game, booking → bookings, photo → profile).

## 2. What must be built
| # | Part | Owner | Detail |
|---|---|---|---|
| P1 | **Device tokens table** (migration) | Main | `push_devices(profile_id, token, platform, app_build, created_at, last_seen_at, disabled_at)`.<br>Unique on token.<br>RLS: a player inserts and deletes only their own rows, through functions `register_push_device(token, platform, build)` and `forget_push_device(token)`.<br>No client can read other players' tokens. |
| P2 | **Sender** | Main | A server route on a schedule, or called after notice inserts, through a claim function like `claim_notifications_to_email`. For each unsent notice it:<br>• claims a batch (`push_claimed_at`, `pushed_at`, no double sends);<br>• builds the text with `push_text`;<br>• posts it to Expo's push service with the player's tokens;<br>• records the tickets.<br>A receipt check removes tokens Expo marks `DeviceNotRegistered`. |
| P3 | **App: module and permission** | Aux | `expo-notifications` (native: **new build**).<br>The permission is asked at a moment that makes sense (after the first booking or game), never at launch.<br>A clear explanation; the app keeps working fully without push. |
| P4 | **App: token lifecycle** | Aux | Register on sign-in, and whenever the token changes.<br>**Forget on sign-out and on account switch, before the next account signs in**, so the previous account's notices never reach the next person.<br>Re-register on app start when the stored owner differs. |
| P5 | **Deep links** | Aux | The notification carries only `{ notification_id }`. On tap, the app reads the notice, under the current session, and routes it like Activity. The notice is also marked read through `mark_notices_read_for`.<br>A notice belonging to another account (an old push after an account switch) opens Activity, never the other account's content. |
| P6 | **Privacy** | Main + Aux | Lock-screen text from `push_text` only (kind, sport and time; no message text, no phone, no email).<br>An option to hide details on the lock screen.<br>Privacy policy and store declarations updated (notification tokens are device identifiers). Counsel review. |
| P7 | **Delivery failures** | Main | Expo errors are retried with backoff.<br>`DeviceNotRegistered` disables the token.<br>A run with failures reports to Sentry (fixed text, a code only).<br>A token unseen for 60 days is removed. |
| P8 | **Preferences** | Main + Aux | A per-player switch: "Push notifications: on/off". It defaults on after the OS permission is granted, and is stored on the profile. |
| P9 | **Tests** | Main + Aux | Database: token isolation; forget on sign-out; claim with no double send.<br>Sender: mocked Expo answers (ok, `DeviceNotRegistered`, 429, 5xx).<br>App: permission denied, token rotation, account switch, tap routing.<br>Device acceptance on both platforms. |

## 3. Paul's configuration (accounts and keys; each approved)
- **Apple:** an **APNs key** (`.p8`, Key ID, Team ID) uploaded to EAS for `app.matchslot.mobile(.staging)`, and the Push Notifications capability on both App IDs.
- **Google:** a **Firebase project**. The Android app's `google-services.json` (package `app.matchslot.mobile(.staging)`) and the FCM v1 service account key, uploaded to EAS.
- **Expo:** an access token for the sender, server-side only (Vercel environment variable).

## 4. Order and effort
1. P1 + P2 + P7 behind a switch that is off (Main, about 1 day).
2. P3–P5 + P8 in a branch (Aux, about 1 day).
3. Paul's configuration.
4. New staging builds; device acceptance (P9); privacy review (P6).
5. The production build at the public launch.

**Total:** about 2–3 engineering days, plus configuration and one build cycle. Nothing here changes the 0.7.0 OTA.
