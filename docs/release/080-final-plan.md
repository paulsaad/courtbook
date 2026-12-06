# MatchSlot 0.8.0 — FINAL consolidated plan for independent review (Aux + Main, 6 Dec, night): defects, read rules, booking confirmations, native push, app-icon badges, profile photos

**Status: for independent review (ChatGPT) before any implementation.**
- Nothing is implemented, merged, migrated, built or published.
- OTA 2 `7025b722` stays frozen; 0.7.0 is closed (A0–A21).
- This document **supersedes** both 6 Dec drafts:
  - Main's "MatchSlot 0.8.0 — consolidated plan … revision 2";
  - Aux's "… revision 2: Paul's decisions applied".

  It keeps every agreed point and settles the differences (§0.2).
- **[Main to confirm]** marks backend points not yet confirmed by Main on #279; all are listed in §12.
- Code facts were checked on int `f701c52e` (0115–0122), OTA 2 `7025b722`, OTA 1 `f1918083` and the builds' bundle `5360fc01`.

## 0. Decisions

### 0.1 Paul's decisions (6 Dec)

| # | Paul's decision | Effect on the plan |
|---|---|---|
| P1 | Missing Bell badge: **Option A**. A join request counts as read only when it is actually visible; new requests are highlighted. **Confirm the root cause with Main first** | Replaces Main's D8 recommendation ("viewing a game clears it"). §2 |
| P2 | Fix the false offline warning; keep every genuine check and booking/payment protection | §5 |
| P3a | No chat message text in push previews | As Main's D4 |
| P3b | Every successful booking gets one confirmation, **including pay-at-the-club** | 0123 (§1) as Main designed |
| P3c | **Three** preferences: Messages, Games, Bookings | Replaces Main's D6 (two switches) |
| P3d | Turning push off never turns off in-app notices | The preferences filter push sends only, never the notices |
| P3e | Icon badge = unread conversations + unread non-chat notices | As Main's badge (`unread_notice_counts`) |
| P3f | Group chat notifications, **without suppressing later unread messages** | Main's 30 s throttle gets a trailing send. §3.4 |
| P3g | Unread state synchronised **across devices** | Moves Main's D7 (silent badge sync) **into 0.8.0**. §3.5 |
| P3h | Correct tap navigation | §3.3 |
| P3i | Secure tokens, account switch, sign-out, deletion | §3.2 |
| P4 | Fix the Android Profile status-bar overlap | §6 |
| P5 | Profile-photo activation in the plan | §7 |
| P7 | Notices are read only when **their content** was seen, not because a screen is open. Activity clears only rows seen. Reconnection refreshes both counters. A failed count keeps the last valid counts. Diagnostics hold no private data. The offline fix keeps booking safety | §2.2 |
| P8 | An older version marked read never clears a newer one. Visibility timers run only in the foreground on the active screen. No duplicate subscriptions, overlapping requests or uncontrolled retries. The website behaves the same | §2.3–2.4 |
| P6 | **One 0.8.0 release**; an intermediate OTA 3 only for a critical defect | Option A, the offline fix and the status bar go into 0.8.0, not an OTA. None is critical: no booking, payment or data risk |

### 0.2 Differences between the two drafts, settled here
| Topic | Main's revision 2 | Aux's revision 2 | **Final** |
|---|---|---|---|
| Device identity | installation id + token; `register_push_device(installation, token, platform, build)`, `unregister_push_device(installation)` | token-keyed | **Main's installation model**: survives token rotation |
| Payload | `{t:"b"/"g"/"c", id, profile_id}` | `{v, t:"n", id, k, m, b, p}` | **`{v:1, t:"b"/"g"/"c", id, n?, r?, k?, s?, p}`**: Main's routing types, plus notice id and rev (clearing, R1), kind (requests in view) and profile (account guard). IDs only |
| Game's court-booking confirmation opens | booking details (Paul's routing rule) | the game | **Booking details** (Paul's rule). D2 closed |
| Chat push text | sender's first name and the game, no text | no name, no text | **"Rami: new message in your Padel game, Sat 20:00"**; grouped **"3 new messages in your Padel game, Sat 20:00"**. No message text |
| Chat throttle | one per conversation per 30 s | + trailing send | **Trailing send**: a later message is never dropped (§3.4) |
| Badge sync | in 0.8.0, coalesced | in 0.8.0 | Agreed, with version-safe clearing (R1) |
| Photo pushes | drop | dropped | **None** (0117 answers at upload) |
| Preferences | three switches proposed | three switches | **Messages, Games, Bookings** (Paul) |

### 0.3 Still open for Paul (recommendation first; neither blocks implementation)
- **D1:** no Bell notice or push for the player's **own** cancellation (the screen confirms it).
- **D3:** amounts in the confirmation text: yes.

## 1. Booking confirmation (migration 0123, Main; backend only)

Main's design stands:
- a deferred at-commit trigger writes **one** `booking_confirmed` per booking (unique partial index, insert-once, outbox fallback, never fails a booking or payment);
- it carries `booking_id`, plus `match_id` when the booking is linked to a game;
- text with court, time and payment line.

**Aux's compatibility answer to Main (verified in code):**

| App | `booking_confirmed` with `booking_id`, no `match_id` | Marked read |
|---|---|---|
| OTA 2 `7025b722` (installed now) | Opens `/booking/[id]` | The booking screen marks its own notices (`useMarkGameRead(…, "booking")` by `booking_id`, chat excluded). Activity marks what it shows |
| OTA 1 `f1918083` (rollback target) | Opens Bookings (the list) | Activity marks what it shows |
| Builds' own bundle `5360fc01` | Shown in Activity, not a link | Activity marks what it shows |

So 0123 needs no app change and can go to staging before 0.8.0 under its own authorization. **Routing:** a game's court-booking confirmation also opens the booking (Paul's rule), so 0123 writes `booking_id` without `match_id`.

**Device check:**
1. Book pay-at-the-club.
2. Exactly one Bell notice, with the payment line.
3. Tapping it opens the booking.
4. The Bell clears.

## 2. Missing Bell badge: root cause (awaiting Main's evidence) and read rules

### 2.1 Root cause: intermittent (Paul's repeat at 18:40 passed)
Paul repeated the test at 18:40 and everything worked: the Bell badge, the unread row in Activity, and the tap to the game. So the server writes the notice correctly. The first failure is **intermittent**, and the investigation covers refresh timing, connectivity recovery and races. Notice creation is not assumed to be broken.

**Every path that can leave the Bell without a number** (checked in the OTA 2 code, 7025b722):

| # | Path | Symptom | Duration |
|---|---|---|---|
| T1 | **Marked read by a visible screen.** The game page marks its game's notices whenever the count changes. The page is open right after "Post game" or reopened on return to the app. Activity marks everything it lists | No number at all; the Activity row has no red dot | Permanent (it is read) |
| T2 | **Reads paused by a false "offline" display** on reopening (A20 issue 2). While "offline" shows, React Query pauses every read, including the counts, the 30 s poll and the reads that Realtime triggers. They run when the display returns online | No number until the warning clears | Seconds, up to the next connection check |
| T3 | **Realtime gap on return.** The channel is closed in the background and re-opened on return (needs socket connect, auth and join). Postgres changes have no replay. A notice committed after the return-time count read but before the channel is joined is missed | No number until the next poll | Up to 30 s |
| T4 | **A failed count read** keeps the last good number (0 before the request) | No number until the next success | Up to 30 s |
| T5 | **Notice queued by the server** (the organiser's profile row busy at that instant, 0119). It is delivered at the organiser's next count read | No number until then | Up to 30 s |

**Ruled out by test:**
- **A channel re-use race** when the app goes inactive and active quickly. Realtime-js can return an existing channel of the same name; the worry was that it returns one still closing, leaving no subscription.
- Reproduced against a local fake Realtime server with the installed realtime-js 2.119: a leave whose answer is delayed 2 s, then a return after 0.3 s. Version 2.119 closes and drops the old channel at once, and the new one joins normally.
- It becomes a regression test, so a library upgrade cannot bring it back unnoticed.

**Only T1 gives "never a number". T2–T5 delay it by seconds to about 30 s.**

**To decide (data, no change needed):**
1. **Main, read-only staging query (times only):** for **both** join requests to Paul's iPhone account, the failing one (afternoon) and the 18:40 one: `created_at`, `read_at`, `read_at - created_at`, plus any `notice_outbox` row for them (queued?).
   - Read seconds after creation → **T1**.
   - Read when Paul opened Activity, minutes later → the Bell was stale (**T2–T5**).
   - An outbox row → **T5** contributed.
2. **Paul:**
   - which screen the iPhone was on the first time, and whether it had just been reopened;
   - whether "You're offline" showed around that moment;
   - whether the Activity row had the red dot.

**Evidence so far (Paul, 6 Dec evening):**
- At **18:23** the first request was shown in Activity **without the red dot**. The red dot marks every row that was unread when Activity opened, so the notice was **already read** before Activity was opened.
- Only a mark-read sets `read_at`:
  - a visible game page (T1);
  - Activity itself on an earlier visit;
  - another session of the same account, i.e. the website or the other phone signed in as the organiser.
- T2–T5 delay a number but never make a notice read.
- The "offline" warning was captured at **18:24**, after the request. That does not explain a read notice.
- The 18:40 repeat passed.
- Which screen was open is not known.
- **Leading hypothesis: T1 (or another session of the same account). Not concluded:** Main's `read_at − created_at` for both requests decides. Until then the root cause stays open.

**Fixes in 0.8.0 (all small, app only):**
- **T1:** Option A (§2.2).
- **T2:** the offline fix (§5). Also, a return to the app that shows "offline" re-reads the counts as soon as the display returns online. That already happens: `refetchOnReconnect` covers it.
- **T3:**
  - watch the Realtime channel's status;
  - on **SUBSCRIBED**, re-read the counts, Activity and the inbox once (closes the gap);
  - on **CHANNEL_ERROR / TIMED_OUT / CLOSED** while the app is in front, re-join with backoff (1, 2, 5, 10, 30 s).
- **T4:** after a failed count read, retry after 5 s (then the normal 30 s), instead of waiting a full poll.
- **T5:** server side, unchanged. The 30 s poll and the Realtime INSERT on delivery cover it.
- **Diagnostics (test builds only, privacy-safe), added to Profile → Test tools → Connection log:**
  - Realtime status changes;
  - each count read (start, numbers, failure);
  - each mark-read (scope, how many, outcome).

  No IDs or names. A screenshot then explains any future occurrence.

**Regression tests (jest):**
- T1: Option A cases.
- T2: a paused count read resumes when online is shown.
- T3: SUBSCRIBED triggers the catch-up read; an error re-joins with backoff; no re-join in the background or after sign-out.
- T4: the retry after 5 s.
- The real realtime-js pause/start sequence (the reproduction above).

### 2.2 Read rules: read only what was actually seen (Paul's requirements, 6 Dec evening)

**Rules (app; website to match, Main):**
1. **No notice is marked read because a screen is open.** A notice is marked read only when the content it is about has been **on screen**:
   - at least half visible;
   - for about 1 s;
   - app in front;
   - same account.
2. **Content shown per notice kind** (the game page):

   | Kinds | Read when this is visible |
   |---|---|
   | `join_request` | that requester's row in "requests waiting" |
   | `join_accepted`, `join_declined`, `player_removed` (the player's own status) | the status card at the top of the game |
   | `player_joined`, `player_left`, `match_full_waiting` (organiser) | the players section |
   | `match_cancelled` | the "Cancelled" banner |
   | `booking_moved`, `booking_unlinked`, `court_resolved`, `court_lost` | the court and time section |
   | any other kind | the top of the game page |

   - **Booking page:** booking notices are read when the booking summary is visible.
   - **Chat:** unchanged (the read-through of the newest message on screen).
   - **Requests** are matched by `actor_id` = the requester. **[Main to confirm]** that it is set and readable.
3. **Activity never clears what was not seen.** Only rows that have been on screen (list viewability, same threshold) are marked. Rows below the fold stay unread, with their red dot, until scrolled into view. Opening Activity alone clears nothing else.
4. **Highlight:**
   - a notice that is still unread when its content first appears, or arrives while it is shown, gets a "New" label and an emerald edge for that visit;
   - a light haptic for an arriving join request.
5. **Exactly what was shown:** marked as (id, rev), as today; a version refreshed since stays unread.

**Counters:**
6. **Reconnection refreshes both counters at once.** A single `unread_notice_counts()` read happens on each of:
   - the display returning online;
   - Realtime **SUBSCRIBED**;
   - the app returning to the front.

   Both the Bell and Messages come from that one call.
7. **A failed count read keeps the last valid counts** (never a guessed 0). Before any answer, no number is shown. After a failure: a retry after 5 s, then the normal 30 s poll.

**Diagnostics (test builds only):**
8. **Fields allowed:**
   - times;
   - event names (foreground, report, shown, realtime status, count read, mark read);
   - yes/no values;
   - the two counts;
   - the scope name (game, booking, chat, activity);
   - how many were marked;
   - outcome codes.
9. **Never logged:**
   - IDs (notice, game, booking, user);
   - names, message text, emails or phone numbers;
   - tokens or keys;
   - URLs.
10. In memory only (last 40 events), never sent anywhere; shown under Profile → Test tools for a screenshot.
11. A unit test checks every log entry against the allowed fields.

**Offline fix safety (§5):**
12. Reservation, cancellation and payment still check the **strict** connectivity signal immediately before sending, and re-check on reconnection, exactly as today. These paths are not touched.
13. A real loss of connection outside the 3 s resume window still shows the warning at once and stops sending.
14. Tests prove both; the existing booking-safety suites stay unchanged and green.

**Regression tests for §2.2 (jest):**
- An open game page with the request row off screen → stays unread.
- Scrolled into view for 1 s → marked (id, rev).
- Activity with 30 notices, 8 on screen → only those 8 marked; scrolling marks the next ones.
- A notice arriving while its row is visible → marked after 1 s and highlighted.
- Background or another account → nothing marked.
- Reconnect → exactly one counts read, both numbers updated.
- A failed read → last counts kept, retry after 5 s.
- Diagnostic entries contain only the allowed fields.
- Booking, cancel and pay guards unchanged when offline.

### 2.3 Safety requirements for read state, timers and reconnection (Paul, 6 Dec night)

**R1 — An older version marked read never clears a newer one.**
- **Server (exists, 0121):** `mark_notices_read_v` marks only an exact (id, rev). A notice refreshed since is returned as `stale` and stays unread.
- **App cache:** only the exact `id@rev` that the server marked is set read. A newer version that reached the cache during the call stays unread (as on 7025b722).
- **Visibility timers:** a timer is bound to the (id, rev) on screen when it started. If the notice is refreshed while the timer runs, the timer restarts for the new version.
- **Delivered notifications:** a clear request (a local read, or a silent sync) carries `r`, the rev that was read. The phone removes a delivered notification only if its own `r` ≤ that rev. A newer push for the same notice stays.
- **Badge:** always the server's count after the read, never computed by subtracting on the phone.
- **Push send:** the claim re-checks that the notice is still unread **at its current rev**. A send for an older rev that was overtaken is replaced by the newer one: unique per (device, notice, rev), collapse id per notice. **[Main to confirm]**
- **Website:** the same exact-version marking (§2.4).

**R2 — Visibility read timers run only in the foreground, on the active screen.**
- A timer starts only while all of these hold:
  - AppState is `active`;
  - the screen is focused;
  - the content is at least half visible;
  - the signed-in account is the one the screen was opened for.
- It is cancelled at once on any of:
  - background or `inactive`;
  - blur or navigation;
  - scrolling out of view;
  - sign-out or an account switch;
  - unmount.

  A later return starts it from zero.
- No timer survives its screen. Nothing is marked from a cached list after a return: the content must be shown again.
- **Website:** `document.visibilityState === "visible"`, window focused, and an IntersectionObserver; the same 1 s.

**R3 — No duplicate subscriptions, overlapping requests or uncontrolled retries.**

| Mechanism | Rule |
|---|---|
| Realtime channel | **At most one per signed-in account.** A guard holds it; a new one is created only after the old one is removed (awaited); a unique topic suffix per start. Re-join on error is **single-flight** with backoff 1, 2, 5, 10, 30 s, then every 30 s while in front. It stops in the background, on sign-out and on an account switch. Regression test with the real realtime-js |
| Unread counts | One query key; concurrent reads de-duplicated. Triggers (return to front, reconnect, SUBSCRIBED, Realtime events, poll) are folded: at most one read in flight; a trigger during a read gives **one** follow-up read, never a queue |
| Count read failure | Last valid counts kept. Retry after 5 s, then the normal 30 s poll. The retry is a single timer, replaced, never stacked |
| Mark-read | Single-flight per screen (as now); bounded retries at 2, 8, 30 s, then stop until the next trigger. Never retried in the background or for another account |
| Push registration | Single-flight; on sign-in, token change and launch. A failure is retried at the next launch or token change, not in a loop |
| Unregister (sign-out offline) | Stored; retried **once** at the next launch, before anything else, only while the old session is valid. The server's session check covers the rest (§3.2) |
| Connectivity re-check | One re-ask per grace window; a newer report cancels the old question (as now) |
| Server sender **[Main]** | Unique sends; capped retries with backoff, then escalation to health. The wake and the cron cannot double-claim (`SKIP LOCKED`). Badge updates coalesced per account |

**Tests:**
- R1:
  - rev 1 marked while rev 2 arrives → rev 2 unread in the cache, on the server and in the notification shade;
  - a clear for rev 1 keeps a delivered rev 2.
- R2:
  - background, blur, scroll-out and account switch each cancel the timer;
  - no mark after a return without re-showing.
- R3:
  - repeated active/inactive toggling → exactly one channel;
  - a burst of 10 triggers → at most 2 count reads;
  - a failing server → the retry schedule exactly as specified, then it stops;
  - no retries in the background.

### 2.4 Website: the same read-state behaviour (Main) **[Main to confirm]**
- Rules 1–7 of §2.2 and R1–R3 apply to the website:
  - the game page marks by content seen, with the same per-kind map;
  - Activity marks rows seen;
  - marking is exact-version;
  - timers run only while the tab is visible and focused;
  - both counters refresh at once on reconnect and on the tab becoming visible;
  - last counts are kept on failure;
  - one Realtime channel per tab.
- One shared description goes in `docs/notifications/CONTRACT.md` (a "read rules" section), referenced by both clients' tests.
- **Acceptance:** §10 "Read rules" run on the website and the app together. Neither client clears what the other still shows as unread.

## 3. Push notifications and icon badges (0.8.0)

### 3.1 Interface (Main's device model; payload merged, §0.2) **[Main to confirm]**

| Call / object | Shape | Who | Notes |
|---|---|---|---|
| `register_push_device(p_installation, p_token, p_platform, p_build)` | void | app, signed in | binds the installation to the caller, taking it from any previous owner in one statement; records the auth session id |
| `unregister_push_device(p_installation)` | void | app, signed in | idempotent |
| `push_preferences()` / `set_push_preferences(p_messages, p_games, p_bookings)` | booleans, default true | app, signed in | push only (P3d) |
| `unread_notice_counts()` | `{notices, messages}` (exists, 0121) | app | badge = notices + messages |
| Payload, booking | `{v:1, t:"b", id:<booking>, n:<notice>, r:<rev>, k, p}` | sender | opens `/booking/[id]` |
| Payload, game | `{v:1, t:"g", id:<match>, n, r, k, p}` | sender | opens `/game/[id]`; `k:"join_request"` opens with the requests in view |
| Payload, chat | `{v:1, t:"c", id:<match>, s:<seq>, p}` | sender | opens `/chat/[id]` |
| Silent sync | `{v:1, t:"s", p, badge, clear:[{n, r} or {c:<match>, s}]}` | sender | iOS badge-only; Android data message (§3.5) |
| Collapse | iOS `apns-collapse-id` and Android tag = `n:<notice>` / `c:<match>` | sender + app | clearing follows R1 |
| Installation id | random UUID in SecureStore, created at first registration | app | never logged |

**Why IDs in the payload:** a tap routes without a network read; `p` is the account guard; the screens re-check access when they open. No names, text or contact data.

**Category mapping (push only):**

| Category | Kinds |
|---|---|
| **Bookings** | `booking_confirmed`, `booking_changed`, `booking_cancelled`, `booking_cancelled_platform` |
| **Games** | `join_request`, `join_accepted`, `join_declined`, `player_removed`, `player_left`, `player_joined`, `match_cancelled`, `match_full_waiting`, `booking_moved`, `booking_unlinked`, `court_resolved`, `court_lost` |
| **Messages** | conversations |

- Photo decisions: none. 0117 screens at upload, so the answer is on screen.
- Admin notices: none.
- Android channels match the three categories, so the phone's own settings also work per category.

### 3.2 Tokens, sign-out, switching, deletion (P3i)
- **Sign-in:** after the session exists and permission is granted, `register_push_device(installation, token, …)`. Also on every token change (`addPushTokenListener`) and at each launch (cheap; refreshes `last_seen`).
- **Sign-out, and an account switch (which signs out first):**
  1. `unregister_push_device(installation)` under the **current** session;
  2. remove delivered notifications and set the badge to 0;
  3. sign out (`scope: "local"`, as today).
- **If step 1 fails (offline), the server must not need it:** Main's send-time check skips a device whose recorded auth session no longer exists. **[Main to confirm]** that a local sign-out ends that session server-side, or that the app's sign-out revokes it. Otherwise the next sign-in's `register` (which moves the installation) is the only fix, and a closed app could still receive the old account's pushes until then.
  - The app records "unregister pending" and retries **once** at the next launch, only while that old session is still valid (R3).
- **Permission revoked in the OS:** unregister at launch.
- **Tap for another account (`p` ≠ signed-in):** opens Home; nothing from the payload is shown.
- **Foreground notice for another account:** dropped.
- **Deletion:** the closing pipeline deletes the account's devices (Main). The app's own deletion screen also unregisters the installation and clears the badge.

### 3.3 Display and taps
- **Permission:**
  - asked at a meaningful moment: after the first booking, after first joining or posting a game, or from Profile → Notifications. Never at launch.
  - Refused → the app works fully; Profile → Notifications says notifications are off in the phone's settings, with a link.
- **Taps:**
  - chat → `/chat/[id]`;
  - a game notice → `/game/[id]`; a join request opens the game with the requests section in view;
  - a booking → `/booking/[id]` (a game's court booking included);
  - an unknown kind → the Bell (Activity).
- **Receiving or tapping a push marks nothing read.** The screen's visibility rules decide (P1 consistency).
- **Foreground:**
  - no banner for the chat currently on screen, or for a request whose game page is open (it is highlighted instead);
  - otherwise a banner, and the counts refresh.
- **Profile → Notifications:** three switches (Messages, Games, Bookings), the OS permission state, and one line: "Turning these off stops notifications on your phone. You still see everything in the app."

### 3.4 Chat grouping without losing messages (P3f; **[Main to confirm]**)
- One notification per conversation on the phone (collapse id `c:<match>`). Each new push **replaces** it: "Rami: new message in your Padel game, Sat 20:00", or grouped "3 new messages in your Padel game, Sat 20:00". No message text.
- **Throttle with a trailing send:**
  - at most one alerting push per conversation per 30 s;
  - a message inside the window is **not dropped**: one push is sent at the window's end with the latest seq and the new count.
  - So a later message always produces a notification, as long as the conversation is still unread for that device's account.
- **Re-alert after a read:** once the player reads the conversation (cursor ≥ seq), the next message starts a fresh notification at once.
- **Unique sends** per (device, conversation, seq), as Main designed; the trailing send uses the highest seq.

### 3.5 Cross-device synchronisation (P3g, now in 0.8.0)
- **Server, [Main to confirm]:**
  - when a notice is marked read, or a conversation cursor advances, queue a **silent sync** to the account's **other** devices;
  - debounced per account (about 5 s);
  - carrying the new badge and the keys to clear, each with the rev read (R1: a newer version is never cleared).
- **iOS:** a badge-only push (no alert) updates the icon even when the app is closed. Clearing delivered notifications happens at the next launch, or when a later push arrives, since iOS gives no background execution for alert-less pushes without content-available.
  - **[Aux]** content-available + a background task is possible but throttled by iOS, so best effort.
- **Android:** a data message wakes the app's notification task, which removes the cleared notifications and sets the badge.
  - On Samsung with battery optimisation this is **best effort**: if the task does not run, the next push or opening corrects it.
- **In the app:** every return to the front re-reads `unread_notice_counts()`, sets the badge, and removes delivered notifications whose target is read.

### 3.6 Badges per platform (P3e)
- **iOS:**
  - every alerting push carries `badge` = notices + messages at send time;
  - silent syncs update it (§3.5);
  - the app sets it on opening and after every mark-read; 0 on sign-out.
- **Android (Galaxy A17, One UI), expected and to be verified on the device:**
  - the launcher shows a badge while the app has notifications in the shade;
  - One UI's numeric style uses the app-set count (`setBadgeCountAsync`), otherwise the number of notifications;
  - the user's "dot only" setting shows a dot;
  - channels have `showBadge: true`.
  - **Acceptance:** after any push, read or opening, the number equals Bell + Messages, or the dot is shown when the user chose dots. When nothing is unread: no badge.
- **Badge ≠ in-app number is a defect** after an opening or a push; between them, a delay until the next sync is accepted.

### 3.7 Server side (Main; from Main's revision 2 §5.2–5.3, with the merged points)

**Migration 0124:**
- `push_devices`: installation id (unique), profile, Expo token, platform, build, **auth session id**, last seen, disabled (with the reason). Several per account. No client table access; only the two RPCs (§3.1).
- `push_outbox` on the 0119 model (claim, attempts, next attempt, escalation, ticket, receipt, error code). **Unique keys:**
  - (device, notice, rev);
  - (device, match, seq);
  - (device, badge generation).
- Preferences: three columns, with `push_preferences` / `set_push_preferences`.
- **`claim_push_work(n)`** (`FOR UPDATE SKIP LOCKED`) re-checks at send time:
  - still unread **at the current rev**, or the conversation cursor still below the message;
  - the device's owner is the recipient, the device is enabled, and **its auth session still exists**;
  - the account is not closing or suspended;
  - the category preference;
  - no block between the recipient and the actor;
  - chat: `conversation_access`;
  - the chat throttle with its trailing send.
- `unread_counts_for(profile)`: badge = Bell + Messages.
- Read changes queue **one coalesced** silent sync per account, carrying `clear` with the revs read (R1).
- Account closing deletes devices and pending pushes.
- `push_health` (read-only):
  - items unsent after 2 min;
  - escalations;
  - failures and deactivated tokens in 24 h;
  - receipts not checked.

**Sender:**
- `/api/internal/push/send`, protected by a bearer secret; batches of 100 to Expo.
- **Timing:**
  - within seconds: a `pg_net` webhook after commit (a new notice, a new message, a read change); no data in it, its secret in Supabase Vault;
  - recovery: a Vercel cron every minute.
- **Expo answers:**

  | Answer | Action |
  |---|---|
  | ok | store the ticket |
  | `DeviceNotRegistered` (ticket or receipt) | deactivate the device |
  | 429 / 5xx / timeout / `MessageRateExceeded` | retry with backoff, capped, then escalate |
  | `InvalidCredentials` / `MessageTooBig` | no retry; alert (code only) |

  A receipt pass runs 15+ min after sending.
- A crash between Expo's answer and our record repeats at most one push per key; the collapse id makes the phone replace it.
- Kill switch `PUSH_ENABLED` (off until activation); the Expo token is a server-only Vercel variable.
- Text only from `push_text` / `push_text_booking`; the chat texts of §3.4 need a `push_text` change.
- Tokens are never logged.

## 4. App 0.8.0 contents (Aux; one native release)

| Item | Section |
|---|---|
| `expo-notifications` and its config plugin; `POST_NOTIFICATIONS` allowed; three Android channels; iOS push entitlement | §3 |
| Permission flow; Profile → Notifications with three switches | §3.3 |
| Token lifecycle, sign-out/switch order, deletion | §3.2 |
| Tap routing with the account guard; foreground suppression | §3.3 |
| Badge set/clear; delivered-notification clearing; Android background notification task for silent syncs | §3.5–3.6 |
| Read rules: every notice read only when its content was on screen (not just the screen open); Activity marks seen rows only; highlight; counters on reconnection; last counts kept on failure; privacy-safe diagnostics | §2.1–2.2 |
| False offline on reopening | §5 |
| Android status-bar strip on the tab pages | §6 |
| Photo flows rechecked against 0117 with uploads on | §7 |
| R1–R3: version-safe marking and clearing; foreground-only timers; one channel, folded reads, bounded retries | §2.3 |
| Version **0.8.0**: new runtime, so the 0.7.0 builds keep OTA 2 and never receive 0.8.0 code | — |

**Estimate:** about 3.5–4 working days of app work plus one build cycle (push about 2 days; sync, preferences and the read rules about 1.5 days; offline and status bar half a day), after the root cause is confirmed and the plan approved.

## 5. False offline warning on reopening (0.8.0)
Causes and the fix are in "A20 findings and plan (6 Dec)" §2. In short:
- within 3 s of resuming, a "not connected" report is shown only if it is still true after a re-check;
- the grace window starts on any change away from background;
- "connected but unreachable" is shown only after two failed checks, or a failed request to our server with no answer;
- reads are not paused by one slow probe.

**Unchanged:**
- the strict signal used immediately before reserving, cancelling and paying;
- a real loss of connection still shows at once outside the 3 s window and still stops sending.

**Evidence wanted before coding:** a screenshot of Profile → Test tools → Connection log right after the next false warning.

## 6. Android Profile under the status bar (0.8.0)
- An opaque strip in the page colour, the height of the status bar, on the tab pages (Profile, Bookings, Courts, Games). Scrolled content passes under it, not under the clock.
- Checked at the largest text size, with the offline bar and the test-mode strip.
- A screenshot (at rest, or scrolled?) confirms the case before the fix.

## 7. Profile-photo activation (with Main)

**Current state:**
- 0117 is on staging: automatic screening at upload, published at once or refused, no pre-approval, no photo notices.
- Uploads are **paused** (`photo_uploads_paused = on`).
- There is a global daily screening cap (`take_photo_screening_unit`, default 500).

**Remaining before uploads go on:**

| # | Step | Owner |
|---|---|---|
| F1 | **Decision:** the Vision billing protection, kill switch 6b (budget → disable billing on a screening-only project). Quotas lowered as in `VISION-CONFIG.md` | Paul |
| F2 | The Google Cloud project for screening only, the Vision API, a key restricted to Vision, and the budget and kill switch. Guided; the key is never pasted in chat | Paul, guided by Main |
| F3 | The key as a Vercel server variable (staging first); the screening thresholds calibrated on test images; screening and publish tests green | Main |
| F4 | The 24-hour photo-report response rule; the admin hide path verified | Paul, Main |
| F5 | The privacy text: "Photos are checked automatically…" | Main, counsel |
| F6 | **Staging:** uploads on (`photo_uploads_paused = off`), own authorization | Paul |
| F7 | **Device acceptance** on the A17 and iPhone 11, with 0.8.0 or the 0.7.0 builds; the app already supports these flows: <br>• normal photo published, visible to game partners only; <br>• replace twice quickly (the latest wins); <br>• a refused photo (the server's sentence, nothing published); <br>• remove; <br>• daily-cap and paused answers; <br>• a blocked player doesn't see it; <br>• an admin hide; <br>• a report reaches admins | Paul |
| F8 | Production: separately, at the public-pilot gate | Paul, Main |

- Photo activation does **not** depend on 0.8.0: it is server configuration, and the 0.7.0 app handles every answer.
- It can be scheduled independently once F1–F5 are done.

## 8. Sequence (each step separately authorized)

| # | Step | Owner | Gate |
|---|---|---|---|
| 1 | 0.7.0 closed (A0–A21 done) | — | done |
| 2 | **Bell incident classified** (§2.1): Main's `read_at` data for both requests | Main + Aux | Agreed and recorded on #279; the fixes go in 0.8.0 either way |
| 3 | **Main confirms §12**; **this plan reviewed by ChatGPT**; corrections folded in; **Paul approves** and authorizes implementation | Main, ChatGPT, Paul | Written approval |
| 4 | **Main, one integration candidate:** 0123 and 0124 (preflights, postchecks, undo), the sender inert, D9 admin, website read rules (§2.4). ChatGPT review; frozen | Main | Review passed |
| 5 | **Aux, the 0.8.0 app branch** (§4), in parallel. ChatGPT review | Aux | Review passed |
| 6 | **Compatibility:** stage-compat for 0.8.0 against 0124; OTA 1, OTA 2 and the installed builds at 0123/0124, all 0 missing, regressions and refusals | Main + Aux | CI green |
| 7 | **Staging database:** backup verified, 0123, 0124, health; website deploy and deployed acceptance | Paul authorizes; Main runs | Own phrases |
| 8 | **Configuration:** APNs key and Push capability; Firebase and FCM v1 key in EAS; Expo token in Vercel; webhook secret in Vault | Paul, guided | Separate approvals; never pasted in chat |
| 9 | **0.8.0 staging builds**, Android and iOS (EAS), installed over 0.7.0 | Paul authorizes | Build guard green |
| 10 | **Push on, staging only** (`PUSH_ENABLED`, webhook on) | Paul | — |
| 11 | **Device acceptance** (§10) on the Galaxy A17 and iPhone 11, website alongside | Paul, with Aux's checklist | All pass |
| 12 | **Photo uploads on, staging** (§7 F6–F7), after F1–F5; independent of 0.8.0 | Paul | — |
| 13 | **Public-pilot gate:** production migrations and builds; store privacy declarations (push token, photo screening); legal L1–L10 | Paul, Main, counsel | — |

**Critical-defect exception:** only a defect that blocks bookings or payments, or risks data, gets an immediate separate fix (an OTA on 0.7.0 or a hotfix migration), under its own authorization.

**Effort:**
- Main: about 3 days (0123, 0124, sender, D9, website read rules).
- Aux: about 3.5–4 days.
- Plus configuration, one build cycle and acceptance.

## 9. Regression coverage

**Database and sender (Main):**
- 0123: §1 of Main's doc (exactly once on every path and under retries; never fails a booking).
- 0124:
  - token move and isolation;
  - forget;
  - several devices;
  - a session-ended device skipped;
  - unique sends under overlapping claims;
  - re-checks (read, blocked, chat access revoked, closing account, preferences per category);
  - the trailing chat send (no message lost; a fresh alert after a read);
  - silent sync debounce;
  - health.
- Sender:
  - mocked Expo (ok, `DeviceNotRegistered`, 429, 5xx, partial batch);
  - a crash between send and record (at most one repeat, collapsed);
  - no token in logs.
- Stage-compat: OTA 1, OTA 2 and the 0.8.0 app at 0123 and 0124, all 0 missing, regressions and refusals.

**App (Aux, jest):**
- Permission granted and refused; register on sign-in and on token change; forget before sign-out and on switch; offline forget; revoked permission.
- Payload routing for every kind, and for another account's payload; unknown kind.
- Foreground suppression: the chat on screen; a request with its game open.
- Badge set and clear; delivered-notification clearing by key; silent sync handler.
- Preferences UI and calls.
- Read rules: the §2.2 test list.
- R1–R3: the §2.3 test list.
- Offline: the three reopening paths no longer show; a real loss still shows; booking, cancel and pay guards unchanged.
- Status bar strip.
- **Every existing suite stays green** (1,830 tests today), notably: chat read-through, counts, Messages inbox, Realtime, booking safety, account isolation and the photo flows.

## 10. Acceptance criteria (0.8.0 device session: Galaxy A17 + iPhone 11)

| Area | Criterion |
|---|---|
| Push delivery | Each event kind (§3.1) arrives with the app in front, in the background and **fully closed**, within about 10 s with the wake (or 70 s on the sweep only). No duplicates on either phone |
| Chat grouping | Five messages in 1 minute → one notification per conversation, updated to "5 new messages", **never lost**. A message after the player read the chat → a fresh notification |
| Privacy | No message text or sender name for chat; the lock screen shows only the fixed texts. A blocked player triggers nothing. A removed player gets no chat push |
| Taps | Each kind opens its destination; a join request shows the requests section; a payload of another account opens Home only. Receiving or tapping marks nothing; the visible screen does |
| Preferences | Each switch stops only its category's pushes; the in-app Bell, Messages and Activity are unchanged with all three off. The OS permission off → the app works and says so |
| Badges | iOS and A17: after any push, read or opening, the badge equals Bell + Messages (or a dot by user choice); 0 → no badge |
| Sync | Read on the iPhone → the A17's badge and notification clear by the next push or opening at the latest, and usually within seconds (silent sync). Same in reverse |
| Accounts | Sign-out → no further pushes for that account on that phone (closed app included). Switch → only the new account's. Deletion → no pushes |
| Read rules | The organiser on the game page with the request row off screen → the Bell keeps the request; scrolled into view → highlighted, then read. On Home → Bell +1 within seconds. Activity with more notices than fit → only the rows seen lose their dot. Reconnection → both counters correct at once. A failed refresh never shows 0 |
| Booking confirmation | Pay-at-the-club and online/demo bookings → exactly one confirmation each, with the payment line; tap opens the booking (or the game, D2) |
| Offline | 20 reopenings on Wi-Fi with no false warning; airplane mode still shows the warning and blocks reserve, cancel and pay |
| Status bar | Android Profile, Bookings, Courts, Games: nothing under the clock, at rest or scrolled, at the largest text size |
| Version safety (R1) | A notice refreshed while shown on the other phone: marking the old version leaves the new one unread, on both phones, the website and the notification shade |
| Foreground timers (R2) | Locking the phone, switching apps or tabs, or scrolling away within 1 s of a notice appearing → it stays unread |
| No storms (R3) | 20 quick app switches and airplane mode on and off: the counts stay correct, no duplicate banners, no lasting battery or data use (the Connection log shows one channel and bounded retries) |
| Website parity | The read-rules scenarios give the same unread state on the website as in the app |
| Regression | The A20 checklist sections 1–8 still pass on 0.8.0 |

## 11. Outstanding defects and requirements register (all into 0.8.0 unless stated)

| # | Item | Source | Owner | Section | Status |
|---|---|---|---|---|---|
| X1 | Bell badge missing once for a join request (intermittent; the request was already read at 18:23) | A20 | Aux (+ Main website) | §2 | Cause pending Main's data; fixes planned |
| X2 | False "offline" warning on reopening (iPhone) | A20, earlier reports | Aux | §5 | Planned; Connection log screenshot welcome |
| X3 | Android content under the status bar (Profile; also the other tabs) | A20 | Aux | §6 | Planned; screenshot welcome |
| X4 | No confirmation for pay-at-the-club and own-confirmed bookings | A20 | Main | §1 | 0123 planned |
| X5 | Native push, icon badges, cross-device sync, preferences | Paul | Main + Aux | §3 | Planned |
| X6 | Read rules: content seen, Activity rows seen, exact version, foreground timers | Paul | Aux + Main | §2.2–2.4 | Planned |
| X7 | Admin interface usability (D9) | Paul's staging test | Main | Main's doc | Approved; in Main's candidate |
| X8 | Profile-photo activation | Paul | Paul + Main | §7 | Independent of 0.8.0; needs the Vision decision |
| X9 | Launch items L1–L10 (legal pages, deletion, Apple revocation, store records, certificates, production roll-forward, Play testing, listing, age policy) | launch audit | Paul, Main, Aux | launch pack | Public-pilot gate, not 0.8.0 staging |

## 12. Points for Main to confirm (sent on #279)
1. **The Bell data:** for both join requests (≈18:2x and 18:40), `created_at`, `read_at`, `read_at - created_at`, and any outbox row.
2. `join_request.actor_id` = the requester, readable by the recipient on their own notices.
3. The website applies §2.2–§2.3 (content seen, exact version, foreground timers, counters, one channel).
4. A **local** sign-out is seen by the send-time "auth session exists" check. Otherwise, how is it revoked?
5. The payload in §3.1, including `n`, `r`, `k`, `s` and the silent sync shape.
6. The trailing chat send and the chat texts (§3.4).
7. Send-time re-check at the **current rev**; a superseded rev is never sent (R1).
8. Three preference columns and their RPCs.
9. Effort and sequencing in §8.

## 13. Questions for the independent review (ChatGPT)
1. Are the read rules (§2.2–2.4) sufficient to rule out marking unseen content, on both clients, including races between a refresh and a timer?
2. Is version safety (R1) complete across the server, the app cache, delivered notifications and silent syncs?
3. Do R3's limits prevent duplicate channels, overlapping reads and retry storms, including on rapid foreground and background changes and account switches?
4. **Push isolation:** are installation binding, the session check, unregister-before-sign-out and the `p` guard enough to prevent pushes to the wrong account after an offline sign-out, an account switch or a deletion?
5. Can the outbox, its unique keys, the trailing send, receipts and crash safety produce duplicates or lose a message?
6. Is the offline fix (§5) unable to weaken the strict pre-send checks for booking, cancelling and paying?
7. Privacy: payload IDs, lock-screen texts (first name, no message text), diagnostics fields and store declarations.
8. Is the sequence (§8) correctly gated, and is anything missing from the defect register (§11)?

## 14. Ownership
| Part | Owner |
|---|---|
| 0123, 0124, sender, health checks, website read rules, D9, runbook, review pack for the backend | Main |
| App read rules, offline fix, status bar, push, badges, routing, sync handling, diagnostics, app tests, device checklist | Aux |
| Decisions, credentials, authorizations, device testing | Paul |
| Independent review | ChatGPT |
