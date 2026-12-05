# Activity notifications: backend contract (5 Dec; for Aux's Activity bell)

Source of truth: the `notifications` table. One row = one notice to one account. Verified by
`supabase/tests/notifications/contract.sh` (41 checks; existing game notices plus the draft booking notices).

## 1. Reading

| Need | Call | Notes |
|---|---|---|
| The list | `from("notifications").select("id, kind, match_id, booking_id, body, created_at, read_at").order("created_at", { ascending: false }).limit(50)` | RLS: own rows only. `booking_id` exists only with the draft below |
| **The unread count (the red badge)** | `from("notifications").select("id", { count: "exact", head: true }).is("read_at", null)` | **Use this, not the newest 50.** Counting unread rows inside the loaded 50 under-counts once there are more than 50 notices (today's `unreadCount(rows)` in `mobile/lib/activity.ts`). The website already uses the server count |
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
| **`booking_cancelled`** | the booking's player, when **the club** cancels it | booking `booking_id` | **draft** |
| **`booking_changed`** | the booking's player, when **the club** moves it | booking | **draft** |
| **`booking_confirmed`** | the player, when the **server** confirms a pending booking (a fee payment's result) | booking | **draft** |

Rules for the app: a notice with `match_id` and kind `match_message` opens the chat; any other notice with `match_id`
opens the game; a notice with `booking_id` opens that booking (or the bookings list if the app has no booking screen);
photo kinds open the profile; anything else is shown but not a link. The destination screen always re-checks access
(an old notice never grants it).

## 3. Marking read (the same on every device)

| When | Call |
|---|---|
| The player opens a game or its chat | `rpc("mark_notices_read_for", { p_match: id })` (draft). Marks **all** that game's unread notices of this player, including ones not loaded on this device |
| The player opens a booking | `rpc("mark_notices_read_for", { p_booking: id })` (draft) |
| The player opens Activity, or taps one notice | `rpc("mark_notifications_read", { p_ids: [...] })` (existing; own unread rows only; `null` = all) |

Read state lives on the server, so another device shows it after its next refresh. Until the draft is applied, keep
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
- A failure while writing a booking notice never undoes the booking change (it is skipped with a warning).

## 5. Operating-system push notifications: NOT built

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
