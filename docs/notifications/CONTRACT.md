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

## 3a. Read rules (0.8.0; plan §2.2–§2.4). Both clients follow these, and their tests cite this section

**Superseded:** the table above describes 0115-era calls. From 0.8.0 no client marks a notice read because a screen
was opened or rendered.

1. **Marked only when seen.** A notice is marked read only when the content it is about has been on screen. That means:
   - at least half of it visible (for content taller than the window: filling half the window);
   - for about 1 s without interruption;
   - the page or app in the foreground;
   - the browser or phone signed in to the account the screen was opened for, re-checked before each send.
2. **Which content shows which notice (game page; revised 7 Dec after checking the rendered content):** a zone exists
   only while its element shows the notice's content.

   | Kinds (recipient) | Content that must have been seen | Website element |
   |---|---|---|
   | `join_request` (organiser) | that requester's row in the requests (matched by `actor_id`) | the row in "Want to join" |
   | `join_accepted` (requester) | that they are in | the header's "· you're in" line, only while `my_status = accepted` |
   | `join_declined`, `player_removed` (stored as declined) | that they are not in | "You're not in this game.", only while declined |
   | `match_full_waiting` (**the waiting requester**, not the organiser) | the game is full and they are waiting | "This game is full. You're on the waiting list…", only while pending |
   | `player_joined`, `player_left` (organiser) | who is playing now | the players section |
   | `match_cancelled` | the game is cancelled | the header's status pill, only when cancelled |
   | `booking_moved`, `booking_unlinked`, `court_resolved`, `court_lost` | the current time and court | the header's dark block (time, court line) |

   Any other kind is never marked by the game page: only when its own row is seen in the list (Bell, Activity). A new kind
   gets a row here, with a test, first. The chat view of a game (opened from Messages) marks none of the game's notices.
   `court_lost` is in the push category list but no function sends it today.
3. **Lists** (website Bell page, app Activity): only rows that were on screen. Opening the list clears nothing else.
4. **Exact versions:**
   - every mark is `mark_notices_read_v(p_items [{id, rev}], p_read_via)`, with the version shown;
   - a version refreshed since is returned as `stale` and stays unread;
   - a timer is bound to its (id, rev).
5. **Cancelled at once by:** hiding, blur or background, scrolling away, navigation or unmount, and sign-out or an account
   change. A return starts from zero.
6. **Bounded:**
   - marks are batched and single-flight;
   - a failure is retried at 2, 8 and 30 s while active, then waits for the next trigger (shown again, or the page active
     again).
7. **Provenance (0124):** `p_read_via` is one of `web-game`, `web-bell`, `app-game`, `app-booking`, `app-activity`.
8. **Counts:**
   - one read of `unread_notice_counts()` for both numbers;
   - triggered by a return to the foreground, coming back online, Realtime SUBSCRIBED or a change, a local mark, and the 30 s
     poll;
   - folded: one read in flight, one follow-up for a burst;
   - a failure keeps the last counts and is retried once after 5 s.

Website implementation: `src/lib/seen/` (rules and engine), `src/components/seen/Seen.tsx`, `src/lib/foldedRead.ts`.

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
  - **Never given up:** after 10 attempts a notice is **escalated** and still retried hourly until it is delivered, legitimately superseded or dropped, or an admin resolves it. Every admin gets one in-app notice (`notice_delivery_failed`, opens `/admin/notices`; an alert that cannot be written now is written on a later attempt by any path; writing it never waits: one caller at a time writes the admin notices, a caller that finds another one doing it leaves its rows owed for the next run, and only rows no other worker holds are marked alerted); the worker reports `noticeDeliveryFailed` to Sentry on **every** run while any is escalated (from the database totals, so it does not matter which path escalated it); health H4 STOPs while any is escalated, at any age, and H6 while an admin alert is still owed. A notice waiting over 30 minutes: Sentry `noticesWaiting`, health H3 STOP.
  - **Recovery (admins only, idempotent):** `/admin/notices` lists escalated notices (kind, club, booking or game time, attempts, last error; no player details) via `escalated_notices()`; **Retry now** (`retry_notice_now(id)`) makes one due; **Resolve** (`resolve_notice(id, reason)`, reason `club_told_player`, `not_needed` or `other`) closes an escalated notice with the admin recorded. A normal retry cannot be resolved by hand. Retention deletes finished rows only (delivered, superseded, dropped, resolved) after 30 days, never a pending one; the undo refuses while any notice is pending.
  - **Privacy:** ids, kind, time and SQLSTATE; a game notice also its fixed text until it is finished (then cleared). RLS on, no client grant; the actor id is cleared when a row finishes.
  - Tests: `supabase/tests/notifications/retry.sh` (77): the original deadlock; failed delivery; retry with backoff; four concurrent workers; duplicates; superseded and dropped events; closing accounts; game links; the platform fault (mandatory); escalation by either path, admin alerts (including a busy admin row), Sentry totals, health H4 and H6, retention, undo refusal; Retry now and Resolve; the notice row held by a device, the worker not waiting, game notices while a player's row is busy, an account closing; everything at once (club changes, devices marking read, players booking, four workers): no deadlock, no error, one notice per booking. `WITHOUT_DRAFT=1` (0115 only) and `CONTROL=<the reviewed 314c574e 0119>` fail (70 and 17 failures). Checks: `notices_0119_preflight.sql`, `_postcheck.sql` (Q1–Q10). Undo: `0119_down.sql`.
- **Two indicators (Paul, 5 Dec; website and app the same; 0121).** **Bell** = unread general notices (every kind except `match_message`). **Messages** = unread **conversations** (not messages): ten unread messages in one game count 1, ten games with unread messages count 10. Both icons always show; a red count only above zero (99+ cap). No count on Profile or the Activity row. `unread_notice_counts()` returns `{ notices, messages }` (Messages from `unread_conversation_count()`) and delivers the caller's queued notices first; `unread_notice_count()` stays as the legacy total.
- **Realtime (0122, an activation):** publishes `notifications` for Supabase Realtime. The app (Aux #271/#276) subscribes to INSERT and UPDATE on its own rows while in the foreground; the table's RLS (`profile_id = auth.uid()`) decides what each subscriber receives; visitors have no select. DELETE events carry the id only (replica identity DEFAULT, checked); the app does not subscribe to them. Until 0122 is applied the app polls (60 s on Home, focus, foreground). Delivery through Realtime can only be verified on staging, with two devices (read on one, the other's bell drops within seconds).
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

## Conversations and read state (0121)

**Why the legacy chat notice cannot be the source of truth.** `match_message_notify` writes one unread `match_message` notice per game and writes nothing while it is unread. A client that marks that notice read after a newer message arrived marks the newer message read too (tested: `conversations.sh` L3). So Messages is computed from a per-player **read cursor** over a per-game **message sequence**.

**Sequence in commit order.** Every message insert takes its game's `conversation_heads` row (upsert, `FOR UPDATE` implicitly) and keeps it until commit, and gets `seq = last_seq + 1`. A lower number can never become visible after a higher one, so a client that received number N has received every message up to N. Lock note: the head row is taken only by message inserts (exclusive) and read-throughs (`FOR SHARE`); neither holds or then takes a booking, court or payment lock, and the chat insert's other locks (the sender's advisory rate lock, profile key-share for the legacy notice) come after it in the same order every time.

**Unread conversation** for player P and game G: P is the organiser, or an accepted player, and has not hidden G; and there is a message from someone else, not deleted, not from someone P blocked, with `seq` above P's cursor (no cursor yet: sent since P was accepted; the organiser: since the start).

**Calls (signed-in players only):**

| Call | Purpose |
|---|---|
| `my_conversations(p_limit = 30, p_before_at, p_before_match)` | The inbox: every conversation P may access, newest activity first (`activity_at` = last visible message, else the game's creation), ties by `match_id`; next page = pass the last row's `(activity_at, match_id)`. Fields: `match_id`, `sport`, `sport_name` (catalogue), `club_name`, `club_slug`, `timezone`, `start_at`, `end_at`, `status`, `i_organize`, `last_message_at`, `activity_at`, `unread`. Ordered by activity, not by unread first: an unread-first order would move rows between pages as they are read, and keyset pages would skip or repeat them. No text, no sender, no members. No history cutoff; at most 100 per page. |
| `conversation_messages(p_match, p_after_seq, p_before_seq, p_limit = 100)` | Messages with `seq` (same visibility as `match_messages_list`; deleted and blocked blanked). Newer than `p_after_seq`, or a history page older than `p_before_seq`; at most 200. |
| `mark_conversation_read(p_match, p_upto_seq)` | **The atomic read-through.** `p_upto_seq` = the highest `seq` the client actually received. The cursor only moves forward (repeats, retries and two devices: the furthest wins) and never past the last message. Waits for a message insert in flight (head `FOR SHARE`), so its answer `{ read_seq, unread }` is exact. When nothing is left unread it also marks the legacy chat notice read (old clients' Activity). `no_access` for a non-member, including one who lost membership. |
| `unread_conversation_count()` | The Messages number. |
| `mark_notices_read_v(p_items)` | **Version-aware marking** of general notices: `[{ "id", "rev" }]` the client displayed (at most 200). Returns `{ marked, stale: [ids refreshed since], unknown: [ids not yours] }`. A notice refreshed in place (0115/0119 booking notices: `rev` + 1) stays unread. |

**Destinations and marking (new clients):** opening a game marks that game's **non-chat** notices with `mark_notices_read_v` (the ids and revs it loaded); opening a booking marks that booking's notices with `mark_notices_read_v`. A conversation opens the game's **chat view** (website: `/matches/<id>?view=chat#chat`; app: the chat screen), which marks **no** general notice. Opening a game never clears its chat; opening a chat never clears the game's or a booking's notices.

**When a chat counts as read (review of #285):** `mark_conversation_read` is called with the highest `seq` the client **showed**, and only while ALL hold: the end of the thread is on screen; the window is visible **and focused** (a background tab or a window behind another still receives messages but marks nothing; it marks when shown again); the account signed in **now** is the one the screen was opened for (an account switched in another tab marks nothing and the page reloads); the chat is shown (not removed). New messages never scroll the page; the thread's own box follows only if the reader was already at its end. A failed mark is retried while those conditions hold (website: 5 s, 15 s, 30 s, then every 60 s) and on the next open; both calls are idempotent.

**Keeping counts and the inbox current (website):** a Realtime change to the player's own notices (0122) invalidates, and the client re-reads the authoritative numbers (`unread_notice_counts`, `my_conversations`); the change itself carries nothing that is trusted. A poll every 30 s while the page is visible is always on (a message in an already-unread conversation writes no notice; Realtime may be off or disconnected); hidden pages do not poll and re-read on return. Answers are applied in request order only: an older answer that arrives late never replaces a newer one (thread copies: also never one with a lower top `seq`).

**One access rule (review of #288):** a conversation is accessible to the caller only while the game exists and is not cancelled, the caller organises it or is an accepted player, and the caller has not hidden it. `my_conversations` and `unread_conversation_count` list and count exactly those. `conversation_messages` and `mark_conversation_read` refuse everything else with the explicit error **`no_access`** (never an empty list that looks like "no messages"). `mark_conversation_read` locks the game row and the caller's membership row (`FOR SHARE NOWAIT`, game first, as `leave_match` and `decide_join` do) before checking: a removal, leave or cancellation is either committed first (`no_access`) or waits for the read-through; while one is committing the answer is **`busy`** at once (retry; never a wait or deadlock). Clients: `no_access` = stop showing and marking the conversation and refresh the game (website: "You're no longer in this game."); `busy` and any other error = retry later. Tests K1–K10.

**Leaving and rejoining:** unread counts only messages written since the player's **current** acceptance, even with a cursor kept from before: what was written while they were away is history (as for a late joiner), and still readable.

**What old clients can and cannot guarantee (legacy calls stay):**

| Client | Calls | Guarantee |
|---|---|---|
| Installed 0.7.0 builds (5360fc01), OTA 1 (f1918083) | count-only read of `notifications`; `mark_notifications_read(ids)`; marking by game | Their Activity counts legacy notices, as before. **No atomic chat read-through**: marking a game's chat notice can hide a message that arrived meanwhile (it stays unread for new clients, whose cursor is separate). A refreshed booking notice marked by id is marked in its newer version too. |
| #279 / #281 (OTA 2 candidate) | `unread_notice_count`, `mark_notices_read_for`, `mark_messages_read` (0119) | Same limits as above for chat and refreshed notices. Their counts change meaning only where they call `unread_notice_counts` (Messages = conversations from 0121). |
| D3 website | count-only read; `mark_notifications_read` on the Activity page | Legacy, as above. |
| Next website (this candidate) and the next app | the calls in the table above | Atomic chat read-through, version-aware general marking, conversation counts. |

Retirement: `mark_messages_read` (0119) and marking chat by game are superseded by `mark_conversation_read`; `mark_notifications_read` / `mark_notices_read_for` by `mark_notices_read_v`. They stay until no supported client calls them (after the next app update is the only one in use), then a later migration removes them.

**Migration of existing state.** 0121 numbers every existing message per game (by time, then id) and seeds each member's cursor from the legacy notices: an unread chat notice means "read up to the last message before it"; no unread notice means "read everything". Tests Z1–Z5.

**Undo (0121_down):** removes the behaviour, keeps every row (cursors, heads, numbers, notice versions, admin audit) and leaves a marker; messages written while undone get no number. While undone, every client reads chat through the legacy notices. A re-apply numbers the new messages, then (because of the marker) moves each kept cursor **forward** to what the legacy notices now say (the first-seeding rule), never backwards, and removes the marker; a plain re-run moves nothing. Tests Z6–Z8; postcheck Q9.

**Admin audit:** `notice_admin_actions` records Retry now and Resolve (who, when, which notice, how many, reason); no client reads it.

**Queued game notices made misleading by a later state** are superseded at delivery: a join request no longer pending; a waiting-list notice to someone no longer waiting. Every other game event is delivered as it happened (each is a distinct event).

**Closing accounts** (any `account_deletions` status but cancelled) leave the notice queue at once: their queued notices, and queued game notices naming them, are dropped and their text cleared (rows a retry worker holds at that instant are dropped by the worker's own rule).

Tests: `supabase/tests/notifications/conversations.sh` (52; deterministic gates on `pg_stat_activity`, no sleeps for the races): counts (1 per conversation, 10 for 10), read-through with a message in flight, right after, identical timestamps, concurrent senders in commit order, repeats, two devices, account switching, non-member, lost membership, deleted, blocked, hidden, failed request and retry, late joiner, privacy, pagination (complete, deterministic, count independent of page), legacy notice behaviour including the old protocol's loss (L3), game vs chat independence, version-aware marking, the booking writer's version bump, closing accounts, audit, undo and re-apply with backfill. `WITHOUT_DRAFT=1` fails.
