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

## 5. Revision 6 Dec: the backend contract after 0119 (delivery retry) and 0121 (conversations)

Nothing is built. This replaces the parts of section 2 that 0119 and 0121 changed. Configuration (section 3) is
unchanged and still needs Paul's approval; no Firebase, APNs or Expo credential is created by Main.

**What a push is made from: the authoritative notices, never the queue.**
- A **Bell push** is made from a `notifications` row (kind ≠ `match_message`) that exists, is unread, and whose `rev`
  has not been pushed yet. Notices still waiting in `notice_outbox` (0119) are not pushed: they become pushable only
  when delivered into `notifications`. So a push can never announce something the app cannot show.
- A **Messages push** is made per **conversation**, not per notice: from `match_messages` (0121 `seq`) for a member
  whose cursor (`conversation_reads`) is below the newest visible `seq`. Hidden, blocked or deleted messages and
  cancelled games are excluded by the same helpers the inbox uses (`conversation_unread`).
- The lock-screen text stays fixed (`push_text`, `push_text_booking`): kind, sport, time. **Never message text.** A
  chat push says only "New messages in your <sport> game".

**No double sends, no stale sends (dedupe):**

| Case | Rule |
|---|---|
| Same notice, two sender runs | claim with `pushed_rev` (new column) under `FOR UPDATE SKIP LOCKED`; a run pushes only `rev > pushed_rev` |
| A booking notice rewritten (`put_booking_notice` bumps `rev`) | pushed again only if still unread; same collapse id, so the phone replaces the old one |
| A burst of chat messages | one push per conversation per sender run; collapse id = the conversation, so the phone keeps one |
| Read before the sender runs (another device, or the website) | not pushed: the claim re-checks `read_at` (Bell) or the cursor (Messages) at send time |
| Token re-registered under another account | `register_push_device` moves the token to the new owner in one statement (unique token); the old owner's row is gone, so nothing of theirs can reach it |
| Sender run overlaps or crashes | claimed rows not confirmed within 10 minutes become claimable again. A crash between Expo's answer and our record can repeat **one** push for that (notice, rev, token); the collapse id makes the phone replace it, not add a second |

**Tokens and account switch (server side, independent of the app doing the right thing):**
- `register_push_device(token, platform, build)` and `forget_push_device(token)` only; no table access for clients.
- Sending checks, at send time, that the token's current owner **is** the notice's recipient.
- Account closing (`account_deletions` trigger, as 0121 F) deletes the account's tokens; a suspended account receives no push.

**Read state stays one model:** a tap on a Bell push opens the notice and marks it with `mark_notices_read_v` (its id
and `rev`); a tap on a Messages push opens the conversation, whose read-through (`mark_conversation_read`) clears it.
A push never marks anything read by itself. The app icon badge (iOS) = `unread_notice_counts()` general + messages,
the same numbers as the two indicators.

**Deep-link payload (data only, no content):** `{ "t": "n", "id": <notification id> }` or `{ "t": "c", "match": <match id> }`.
A payload for another account (old push after a switch) opens the Bell or the inbox, never the item.

**Preferences:** one switch "Push notifications" and one "Message notifications" on the profile; default on once the
OS permission is granted. The sender honours them at send time.

**Receipts and monitoring** (supersedes the M3 design's separate Supabase cron + function sender, `docs/m3/05-architecture.md`: one scheduler, already monitored, is simpler; the staging/live separation rules there still apply):
- Expo tickets stored per send; a receipts pass 15+ minutes later disables tokens reported `DeviceNotRegistered`.
- The sender runs on the same piggyback pattern as the notice retry (a step inside the scheduled worker, with its own
  time budget), so it is covered by the `deletion-retry` cron monitor; its own result keys go in the worker's answer.
- Health check (read only, like `notices_health`): pushable notices older than 15 minutes not yet sent; failed sends in
  24 hours; tokens disabled in 24 hours.
- Sentry: fixed text with a code only (`push: sender failed`, `push: receipts failed`); never a token.

**Coordination with Aux (P3–P5, P8):** the app registers and forgets tokens through the two functions above, sends the
build number, routes the two payload shapes, and never calls a mark-read function on receipt. Main writes the
migration and sender; Aux confirms the payload and the forget-before-sign-in order before either is built.
