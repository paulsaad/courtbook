# Activity notifications: backend contract (5 Dec; for Aux's Activity bell)

Source of truth: the `notifications` table. Migration **0115** (`supabase/migrations/0115_booking_notices.sql`) adds booking notices, `booking_id`, `mark_notices_read_for`, `unread_notice_count` and the failure log. One row = one notice to one account. Verified by
`supabase/tests/notifications/contract.sh` (41 checks; existing game notices plus the draft booking notices).

## 1. Reading

| Need | Call | Notes |
|---|---|---|
| The list | `from("notifications").select("id, kind, match_id, booking_id, body, created_at, read_at").order("created_at", { ascending: false }).limit(50)` | RLS: own rows only. `booking_id` exists only with the draft below |
| **The unread count (the red badge)** | `rpc("unread_notice_count")` (0115): every unread notice of the signed-in player | **Use this, not the newest 50** (`unreadCount(rows)` under-counts past 50). Before 0115 is applied the call answers PGRST202: fall back to `from("notifications").select("id", { count: "exact", head: true }).is("read_at", null)` (same number, RLS own rows). The website uses the head count |
| Refresh | on focus, on pull-to-refresh, and every 60 s while the app is open (as now) | no realtime channel is needed for the pilot |

## 2. Kinds, recipients and where they open

| Kind | Who gets it | Opens | Exists |
|---|---|---|---|
| `join_request` | organiser (approval games) | game `match_id` | yes |
| `player_joined` | organiser (open games) | game | yes |
| `join_accepted` / `join_declined` | the player who asked | game | yes |
| `player_left`, `player_removed` | organiser / removed player | game | yes |
| `match_cancelled` | accepted and pending players | game | yes |
| `match_full_waiting` | waiting players | game | yes |
| `match_message` | organiser + accepted players except the writer; blocked writers excluded | **chat** of `match_id` | yes; never the message text; at most one unread per game |
| `booking_moved` / `booking_unlinked` / `court_resolved` | game's organiser and players (booking linked to a game) | game | yes |
| `booking_cancelled_platform` | the player | bookings (booking id not stored) | yes |
| `photo_approved` / `photo_declined` | the player | profile | yes (retired with #222) |
| **`booking_cancelled`** | the booking's player, when **the club** cancels it | booking `booking_id` | **0115** |
| **`booking_changed`** | the booking's player, when **the club** moves it | booking | **0115** |
| **`booking_confirmed`** | the player, when the **server** confirms a pending booking (a fee payment's result) | booking | **0115** |

Rules for the app: a notice with `match_id` and kind `match_message` opens the chat; any other notice with `match_id`
opens the game; a notice with `booking_id` opens that booking (or the bookings list if the app has no booking screen);
photo kinds open the profile; anything else is shown but not a link. The destination screen always re-checks access
(an old notice never grants it).

## 3. Marking read (the same on every device)

| When | Call |
|---|---|
| The player opens a game or its chat | `rpc("mark_notices_read_for", { p_match: id })` (0115). Marks **all** that game's unread notices of this player, including ones not loaded on this device |
| The player opens a booking | `rpc("mark_notices_read_for", { p_booking: id })` (0115) |
| The player opens Activity, or taps one notice | `rpc("mark_notifications_read", { p_ids: [...] })` (existing; own unread rows only; `null` = all) |

Read state lives on the server, so another device shows it after its next refresh. Until 0115 is applied (PGRST202), keep
the website's current method (select this game's unread ids, then `mark_notifications_read`).

## 4. Guarantees (tested)
- A player sees and changes only their own notices; no client can create a notice or change its text (only `read_at`).
- The player's own action (book, cancel, release) never notifies them.
- A booking linked to a game produces the game's notice only, never a second booking notice.
- A platform-fault cancellation produces exactly one notice.
- A closing account gets no new booking notice.
- Repeats collapse: a second change to the same booking while the first notice is unread refreshes that notice; a
  second chat message while unread adds nothing; asking to join or accepting twice adds nothing.
- Texts carry no message content, no phone or email, and no other person's details beyond the name already shown
  in the game.
- A failure while writing a booking notice never undoes the booking change: the whole notice logic runs inside one handler, and the failure is recorded in `notice_failures` (where, kind, SQLSTATE; no personal data). `supabase/live/notices_health.sql` (staging-db `notices_health`) STOPs on any failure in 24 hours.
- A booking notice never waits for a lock. Its foreign keys need a key-share lock on the player's (and the actor's) profile, while the booking change already holds court and booking locks; a booking function of the same player can hold that profile and wait for a court (deadlock found by `races/stress_m12` X10 on 5 Dec). The trigger therefore takes those locks with `nowait`: if the player's row is busy at that instant the notice is skipped and recorded (55P03); a busy actor row only leaves `actor_id` empty. Tests L1-L2 in `supabase/tests/notifications/contract.sh`; postcheck Q8.
- **Delivery and retry (0119; Paul 5 Dec: booking safety and notice reliability are both mandatory; revised after ChatGPT's review of 314c574e).** A notice that cannot be written at once is **queued** in `notice_outbox`, never skipped. This covers the booking notices (0115 trigger) and EVERY notice written inside a booking or game transaction: the game notices when the club cancels or moves a game's booking (`sync_match_with_booking`), the MatchSlot-fault cancellation, court resolution, joining and waiting-list notices (`notify`, `notify_waiting`), all through `put_notice`. The queue has no foreign key on the profile, so queuing never waits; only if queuing itself fails is the notice lost (then `notice_failures`, health H1 STOP).
  - **Never waits:** booking `FOR SHARE NOWAIT`, profile and game rows `FOR KEY SHARE NOWAIT`, the existing unread notice row `FOR UPDATE NOWAIT` (a device marking it read, or an account closing, holds it briefly); notices have no unique index, so an insert never waits on another row. The platform-fault rule touches only rows its own transaction wrote (`created_at = now()`, `tx = txid_current()`), locked `NOWAIT`. Busy rows are retried after 1, 2, 4 … 60 minutes.
  - **Automatic:** the deletion worker's scheduled run (every 15 minutes) calls `deliver_pending_notices` after its own work, in its own 5 s budget; its outcome never changes that run's status or heartbeat (before 0119 the run's answer is byte-identical). The player's own `unread_notice_count()` / `unread_notice_counts()` and the website's Notifications page deliver that player's waiting notices first.
  - **Exactly once:** each waiting row is taken `FOR UPDATE SKIP LOCKED` and finished in the same transaction as its notice. A booking notice is the same upsert as the trigger's (one unread per kind and booking); a game notice is inserted once with its fixed text.
  - **Current state wins (booking notices):** the text is built at delivery. Superseded when a later event for the same booking exists or the booking is no longer in the state the event describes; dropped when the booking is gone or someone else's, now linked to a game, or the player's account is gone or closing. **Game notices** are dropped when the recipient, the actor or the game's organiser has a closing or closed account (a delayed notice must not carry a closed account's name), or the game is gone.
  - **Never given up:** after 10 attempts a notice is **escalated** and still retried hourly until it is delivered, legitimately superseded or dropped, or an admin resolves it. Every admin gets one in-app notice (`notice_delivery_failed`, opens `/admin/notices`; an alert that cannot be written now is written on a later attempt by any path); the worker reports `noticeDeliveryFailed` to Sentry on **every** run while any is escalated (from the database totals, so it does not matter which path escalated it); health H4 STOPs while any is escalated, at any age, and H6 while an admin alert is still owed. A notice waiting over 30 minutes: Sentry `noticesWaiting`, health H3 STOP.
  - **Recovery (admins only, idempotent):** `/admin/notices` lists escalated notices (kind, club, booking or game time, attempts, last error; no player details) via `escalated_notices()`; **Retry now** (`retry_notice_now(id)`) makes one due; **Resolve** (`resolve_notice(id, reason)`, reason `club_told_player`, `not_needed` or `other`) closes an escalated notice with the admin recorded. A normal retry cannot be resolved by hand. Retention deletes finished rows only (delivered, superseded, dropped, resolved) after 30 days, never a pending one; the undo refuses while any notice is pending.
  - **Privacy:** ids, kind, time and SQLSTATE; a game notice also its fixed text until it is finished (then cleared). RLS on, no client grant; the actor id is cleared when a row finishes.
  - Tests: `supabase/tests/notifications/retry.sh` (77): the original deadlock; failed delivery; retry with backoff; four concurrent workers; duplicates; superseded and dropped events; closing accounts; game links; the platform fault (mandatory); escalation by either path, admin alerts (including a busy admin row), Sentry totals, health H4 and H6, retention, undo refusal; Retry now and Resolve; the notice row held by a device, the worker not waiting, game notices while a player's row is busy, an account closing; everything at once (club changes, devices marking read, players booking, four workers): no deadlock, no error, one notice per booking. `WITHOUT_DRAFT=1` (0115 only) and `CONTROL=<the reviewed 314c574e 0119>` fail (70 and 17 failures). Checks: `notices_0119_preflight.sql`, `_postcheck.sql` (Q1–Q10). Undo: `0119_down.sql`.
- **Two indicators (Paul, 5 Dec; website and app the same):** the **Bell** counts every unread notice except chat messages; **Messages** counts unread chat message notices (`match_message`, one per game while unread). `unread_notice_counts()` returns both (and delivers waiting notices first); `unread_notice_count()` stays (the total). Opening a game's **chat** calls `mark_messages_read(p_match)` (that game's message notices only); opening the **game** calls `mark_notices_read_for(p_match)` (all of that game's notices). Website: both icons in the desktop top bar and at the top of Home on a phone; Bell opens `/notifications`, Messages `/notifications?show=messages`; **no count on Profile** anywhere. Before 0119 the website reads the same two numbers with count-only reads.
- **Realtime (0120, an activation):** publishes `notifications` for Supabase Realtime. The app (Aux #271/#276) subscribes to INSERT and UPDATE on its own rows while in the foreground; the table's RLS (`profile_id = auth.uid()`) decides what each subscriber receives; visitors have no select. DELETE events carry the id only (replica identity DEFAULT, checked); the app does not subscribe to them. Until 0120 is applied the app polls (60 s on Home, focus, foreground). Delivery through Realtime can only be verified on staging, with two devices (read on one, the other's bell drops within seconds).
- **When to refresh the badge:** on screen focus, on return to the foreground, every 60 s, after marking read, and after the player's own actions that create notices for others (no change to their own count).

## 5. Operating-system push notifications: NOT built (plan: `PUSH-PLAN.md`)

| Part | State |
|---|---|
| Push wording | `push_text(id)` for game kinds (0072) and `push_text_booking(id)` (draft): fixed texts, no message content |
| Device tokens table, registration, opt-out | **none** |
| App: `expo-notifications`, permission prompt, tap routing | **none**; a native module, so it needs a **new build** (not an update) |
| Apple (APNs key) and Google (Firebase project, `google-services.json`) credentials | **none**; Paul's accounts |
| Sender (server route or queue calling Expo's push service), retries, receipts, removal of dead tokens | **none** |
| Lock-screen privacy review | needed before launch |

Estimate: two to three days of engineering (Main: tokens table + sender + tests; Aux: module, permission, routing),
plus Paul's Apple and Firebase setup and a new build of both apps. **For the pilot, the in-app Activity bell with an
accurate unread count is the deliverable; push is a separate decision.**

## 6. Email notices
`/api/notify/email` and `claim_notifications_to_email` exist; no schedule calls them, so no notification email is sent.

## 7. Compatibility
- **Existing notices:** unchanged; `booking_id` is null on them.
- **Installed 0.7.0 apps (before the OTA):** booking notices appear in Activity with their text and the plain bell icon. They are not links there, because the old app links only notices with a game. Nothing errors: the app selects named columns, so the new column is ignored.
- **Aux's corrective candidate 2 (#265):** compatible as is. With the OTA, the bell reads `unread_notice_count`, with the fallback above, and booking notices open Bookings.
