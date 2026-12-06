# MatchSlot 0.8.0 — FINAL consolidated plan for independent review, revision 4 (Aux + Main, 6 Dec, late night): defects, read rules, booking confirmations, native push, app-icon badges, profile photos

**Status: for independent review (ChatGPT) before any implementation.**
- Nothing is implemented, merged, migrated, built or published.
- OTA 2 `7025b722` stays frozen; 0.7.0 is closed (A0–A21).
- **Revision 4** applies the initial independent review of revision 3: fully generic lock-screen texts (D10); acceptance split into guaranteed application behaviour and best-effort OS behaviour (§10); no read-state fallback for unmapped kinds (§2.2); timestamps treated as supporting evidence only (§2.1); photo dependencies explicit (§7).
- **PR #292 is the single authoritative plan.** This revision 3 absorbs Main's "implementation plan v3" (device secret, badge model with generations, booking confirmation exactly-once, no names in pushes). It also adds:
  - Paul's instructions of 6 Dec, late night: offline sign-out and ownership (§3.2), platform behaviour verified (§3.8), safety non-interference (§3.9), recommended product decisions (§0.3);
  - the updated register (§11).
- The club-management review is a **separate track**, outside 0.8.0 scope: project doc "Club management access in the native app: review and register".
- **[Main to confirm]** marks backend points not yet confirmed by Main; all are listed in §12.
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
| P9 | Offline sign-out, switching, delayed and out-of-order pushes, tray cleanup, token changes, shared phones, deletion; platform behaviour verified; no interference with booking, cancellation or payment | §3.2, §3.8, §3.9 |
| P6 | **One 0.8.0 release**; an intermediate OTA 3 only for a critical defect | Option A, the offline fix and the status bar go into 0.8.0, not an OTA. None is critical: no booking, payment or data risk |

### 0.2 Differences between the drafts, settled here (Main v3 + Aux revision 2)
| Topic | **Final** | Why |
|---|---|---|
| Device identity | **Main's installation model**: an app-generated installation id plus a **device secret** (stored hashed on the server, kept in the phone's secure storage). `register_push_device(installation, token, platform, build)` → `{device_secret, badge, g}`; `forget_push_device(installation, device_secret)` works **without a session** | A sign-out wipes the session, so a forget that failed offline can only be retried with a secret that is independent of the account. Aux's earlier "retry under the old session" was wrong |
| Payload | `{v:1, t:"n", id, r, k, b?, m?, p, g}` notice · `{v:1, t:"c", m, s, p, g}` chat · `{v:1, t:"r", p, g, badge, clear:[{n, r} or {c, s}]}` badge sync | Main v3's shapes, plus `r` (the notice version, for R1). IDs only |
| Game's court-booking confirmation opens | **Booking details** | Paul's routing rule |
| Lock-screen texts (all kinds) | **Completely generic** (D10): title "MatchSlot"; body "You have a new message.", "You have a game update." or "You have a booking update." Grouped chat: "You have new messages." | Paul (initial review of revision 3): no names, message content, amounts, sport, court, location, game date or time. Details stay inside the signed-in app |
| Chat throttle | One alerting push per conversation per 30 s, with a **trailing send**: never drops a later message | Paul |
| Badge sync | Main's generation model (§3.8), plus **badge syncs sent with TTL 0** so they never displace a stored alert (§3.9) | Removes Main v3's §7.3 trade-off |
| Photo pushes | None | 0117 answers at upload |
| Preferences | Messages, Games, Bookings; push only | Paul |

### 0.3 Product decisions recommended to Paul (6 Dec, late night); final approval pending
| # | Recommendation | Status |
|---|---|---|
| D1 | **No** notice or push for the player's **own** cancellation; the app confirms it on screen at once. Club cancellations always notify | recommended, for Paul |
| D3 | Amount, currency and payment status in the **in-app** confirmation (Activity and booking details), **not** in the push | recommended, for Paul |
| D9 | **No person names and no private message content** in any push | recommended, for Paul; superseded by D10 |
| D10 | **Completely generic lock-screen texts:** "You have a new message." / "You have a game update." / "You have a booking update." No name, message content, amount, sport, court, location, game date or time. The details are inside the signed-in app | recommended, for Paul (6 Dec, late night) |

## 1. Booking confirmation (migration 0123, Main; backend only)

Main's design stands:
- a deferred at-commit trigger writes **one** `booking_confirmed` per booking (unique partial index, insert-once, outbox fallback, never fails a booking or payment);
- it carries `booking_id` only (Paul's routing rule: a game's court booking also opens the booking);
- **exactly once**, including the retry queue: unique partial indexes on `notifications` and `notice_outbox`, insert-once delivery, and client retries returning the same booking (Main v3 §2);
- **in-app text** (Activity, booking details): court, day, time, club, **amount, currency and payment status** ("Pay $20 at the club", "Service fee $2 paid", "Paid $22 (demo payment)");
- **push text** (lock screen, D10): "You have a booking update." Nothing else.

**Aux's compatibility answer to Main (verified in code):**

| App | `booking_confirmed` with `booking_id`, no `match_id` | Marked read |
|---|---|---|
| OTA 2 `7025b722` (installed now) | Opens `/booking/[id]` | The booking screen marks its own notices (`useMarkGameRead(…, "booking")` by `booking_id`, chat excluded). Activity marks what it shows |
| OTA 1 `f1918083` (rollback target) | Opens Bookings (the list) | Activity marks what it shows |
| Builds' own bundle `5360fc01` | Shown in Activity, not a link | Activity marks what it shows |

So 0123 needs no app change. Paul wants one consolidated 0.8.0 release, so 0123 is applied with the 0.8.0 backend candidate (§8), unless Paul decides to release it earlier on its own authorization.

**Device check:**
1. Book pay-at-the-club.
2. Exactly one Bell notice, with the payment line.
3. Tapping it opens the booking.
4. The Bell clears.

## 2. Missing Bell badge and read rules

### 2.1 Missing Bell badge: intermittent (Paul's repeat at 18:40 passed); root cause pending Main's data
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

**Classification: intermittent. Root cause not yet declared** (Paul, 6 Dec, late night). It waits for Main's corrected database investigation.

**Evidence (Paul):**

| Test | Time | Bell badge | Activity red dot | Other |
|---|---|---|---|---|
| 1 | request ≈ **18:23** | none | **none** (already read when Activity opened) | "offline" warning at **18:24**; which screen was open is not known |
| 2 | **18:40** | yes | yes | the tap opened the game |

- Only a mark-read sets `read_at`:
  - a visible game page (T1);
  - an earlier Activity visit;
  - another session of the same account (the website, or the other phone signed in as the organiser).
- T2–T5 delay a number but never make a notice read.
- **Leading hypothesis:** T1, by Main's v3 sequence. Post game → the app is left on the new game's page → the request arrives → the app reopens on that page → the page marks the game's notices within seconds.
- **Supporting data (Main), not proof:** database timestamps show *when* a notice was marked read and what else was marked in the same instant. They do **not** record which screen or which device did it. Main v3's read-only query, for the 18:00–19:00 join requests, gives created, read, seconds until read, version, "marked together" counts, kinds and games, and queued.
  - Read ≈ 18:24 with exactly one game marked together → **consistent with** T1, but also with the same account on another device viewing that game.
  - Several games marked together → consistent with Activity.
  - Read empty → a display defect.
  - Queued > 0 → T5 involved.
- A definitive attribution needs the 0.8.0 test-build diagnostics (mark-read events with scope, on the phone) or a controlled reproduction. The fixes do not depend on it.
- Main is to run it, or guide Paul to run it in the staging SQL editor (times and counts only).
- **The fixes below are planned whatever the result**: each closes a path that can occur.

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

   - **A kind not in this map is never marked read by the game page.** It is read only when its own row is seen in Activity, or its own content once a mapping is added. New kinds must be added to the map, with a test, before they are marked anywhere other than Activity.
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
| Forget after an offline sign-out | Stored with the device secret; retried single-flight **when the connection returns** while the app runs, and at each launch before anything else, with backoff 2, 8, 30 s per attempt run, then waits for the next reconnect or launch. Never a loop (§3.2 O2) |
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

### 3.1 Interface (converged: Main v3 + R1) **[Main to confirm]**

| Call / object | Shape | Who | Notes |
|---|---|---|---|
| `register_push_device(p_installation, p_token, p_platform, p_build)` | → `{device_secret?, badge, g}` | app, signed in | Binds the installation to the caller, taking it from any previous owner in one statement, and records the auth session id. Returns a new device secret on the first binding, or after a move to another account. Also the launch and foreground **heartbeat** (re-bases the badge) |
| `forget_push_device(p_installation, p_device_secret)` | void | app, **no session needed** | Checks the secret against its stored hash; idempotent |
| `push_preferences()` / `set_push_preferences(p_messages, p_games, p_bookings)` | booleans, default true | app, signed in | push only |
| `unread_notice_counts()` | `{notices, messages}` (0121) | app | the in-app counters |
| Notice push | `{v:1, t:"n", id, r, k, b?, m?, p, g}` | sender | booking kinds → `/booking/[b]`; game kinds → `/game/[m]` (a join request opens with the requests in view) |
| Chat push | `{v:1, t:"c", m, s, p, g}` | sender | `/chat/[m]` |
| Badge sync | `{v:1, t:"r", p, g, badge, clear:[{n, r} or {c:m, s}]}` | sender | iOS badge-only, **TTL 0**; Android data message, TTL 0 (§3.8) |
| Collapse and replace | `collapseId` = `n:<id>` / `c:<match>` (iOS also replaces a shown one); Android `tag` = the same keys | sender + app | clearing follows R1 |
| Installation id, device secret | random UUID and 32-byte secret in SecureStore | app | never logged, never sent elsewhere |

**Category mapping (push only):**

| Category | Kinds |
|---|---|
| Bookings | `booking_confirmed`, `booking_changed`, `booking_cancelled`, `booking_cancelled_platform` |
| Games | `join_request`, `join_accepted`, `join_declined`, `player_removed`, `player_left`, `player_joined`, `match_cancelled`, `match_full_waiting`, `booking_moved`, `booking_unlinked`, `court_resolved`, `court_lost` |
| Messages | conversations |

No push for:
- photo decisions;
- admin notices;
- the player's own actions (D1 for own cancellations).

### 3.2 Ownership and isolation: sign-out, switching, shared phones, deletion (Paul, 6 Dec, late night)

**The residual window, stated plainly:**
- A phone signed out **while offline** cannot tell the server.
- Supabase's local sign-out clears the phone's session first. It then makes a **best-effort** request to revoke the refresh token; offline, that request fails, and the server keeps the session.
- So the server's "session still exists" check does **not** protect this case.
- Until the phone is back online and the app runs, the server still considers the installation bound to the old account and keeps sending its pushes.

**What closes or bounds the window:**

| # | Measure | Closes | Kind |
|---|---|---|---|
| O1 | **Forget before sign-out** (the forget, then clear the tray, then badge 0, then sign out). Online, nothing more is ever sent | online sign-out and switch | guaranteed (server) |
| O2 | **Offline sign-out:** the forget is stored with the device secret and retried **as soon as the connection returns while the app is running** (connectivity listener), and at every launch before anything else. Single-flight, bounded (R3) | the window ends at the first moment the app runs online | guaranteed once the app runs online |
| O3 | The sign-out screen warns when offline: "You're offline. Notifications for this account may still reach this phone until it's back online. Sign out anyway?" | an informed choice | UX |
| O4 | **Signing in as another account** (requires network) re-binds the installation in one statement **before** any other call. The old account's pushes stop from that moment | shared phones, switches | guaranteed (server) |
| O5 | **Device lease:** the server sends only to installations whose heartbeat is newer than **30 days**. A phone signed out offline and never opened again stops receiving after at most 30 days | an unbounded window | guaranteed (server) |
| O6 | **Generic texts (D10):** the lock screen shows only "You have a new message / game update / booking update". It reveals no name, content, amount, sport, place or time | what an exposed push reveals | guaranteed (server texts) |
| O7 | **Delayed or out-of-order pushes for another account:** a tap checks `p`; another account's payload opens Home and shows nothing. A foreground push for another account is dropped. On sign-out and switch, every delivered notification is removed and the badge set to 0 | opening the wrong account's content | guaranteed (app) |
| O8 | **Android: hide another account's pushes before display.** Not done for alerts, so that delivery stays reliable (see §3.8) | — | **not adopted** for 0.8.0 |
| O9 | **iOS: a Notification Service Extension** that checks a "signed out" flag and blanks the text | — | **not adopted** for 0.8.0 (a native extension; iOS cannot suppress an alert without a special Apple entitlement). Revisit if acceptance shows a need |

**Remaining exposure after O1–O7:** a phone signed out while offline, left closed, can show the old account's **generic** lock-screen texts until it is next opened online, at most 30 days. It never shows names, message text or amounts. Tapping never opens the content. This is recorded as an **accepted pilot limitation**, for Paul's approval.

**Other cases:**

| Case | Behaviour |
|---|---|
| Token change (`addPushTokenListener`) | `register_push_device(installation, newToken, …)`, single-flight; the server replaces the token on the same installation row. The old token is invalid at the provider, and its receipts deactivate nothing else |
| Reinstall | A new installation id and secret. The old installation's token fails with `DeviceNotRegistered` and is deactivated; the lease (O5) ends it anyway |
| OS permission revoked | At launch, forget; the in-app counters are unchanged |
| Several phones, one account | Each installation is its own row; sends and badge per device |
| Shared phone, two accounts in turn | O4: one installation, one account at a time. Delivered notifications and the badge are cleared at each switch |
| Account deletion | The closing pipeline deletes the account's installations and pending pushes when closing **starts**, not when it completes. The app's deletion screen also forgets the installation and clears the tray and badge |
| Suspended account | No sends (claim check) |
| Blocked actor, revoked chat access | No sends (claim check) |

**Tests:**
- online sign-out (nothing sent after);
- offline sign-out (forget retried on reconnect and at launch; then nothing sent);
- the 30-day lease;
- a switch to account B (A's pushes stop at the re-bind; the tray and badge are cleared);
- a payload for another account (tap opens Home; foreground dropped);
- token rotation;
- reinstall;
- deletion at closing start;
- a forget with a wrong secret refused.

### 3.3 Display and taps
- **Permission:**
  - asked at a meaningful moment: after the first booking, after first joining or posting a game, or from Profile → Notifications. Never at launch.
  - Refused → the app works fully; Profile → Notifications says notifications are off in the phone's settings, with a link.
- **Taps:**
  - chat → `/chat/[id]`;
  - a game notice → `/game/[id]`; a join request opens the game with the requests section in view;
  - a booking → `/booking/[id]` (a game's court booking included);
  - an unknown kind → the Bell (Activity);
  - another account's payload (`p` ≠ signed-in) → Home, showing nothing (O7).
- **Receiving or tapping a push marks nothing read.** The screen's visibility rules decide (P1 consistency).
- **Foreground:**
  - no banner for the chat currently on screen, or for a request whose game page is open (it is highlighted instead);
  - otherwise a banner, and the counts refresh.
- **Profile → Notifications:** three switches (Messages, Games, Bookings), the OS permission state, and one line: "Turning these off stops notifications on your phone. You still see everything in the app."

### 3.4 Chat grouping without losing messages (P3f; **[Main to confirm]**)
- One notification per conversation on the phone (collapse id `c:<match>`). Each new push **replaces** it (iOS `collapseId`, Android `tag`): "You have a new message.", then "You have new messages." when grouped (D10). The count and the game are shown only inside the app.
- **Throttle with a trailing send:**
  - at most one alerting push per conversation per 30 s;
  - a message inside the window is **not dropped**: one push is sent at the window's end with the latest seq and the new count.
  - So a later message always produces a notification, as long as the conversation is still unread for that device's account.
- **Re-alert after a read:** once the player reads the conversation (cursor ≥ seq), the next message starts a fresh notification at once.
- **Unique sends** per (device, conversation, seq), as Main designed; the trailing send uses the highest seq.

### 3.5 Badge model and cross-device synchronisation (Main v3 §7, with the TTL-0 correction)

**Principle:** every phone's badge converges on the server's count, Bell + Messages. The count is **computed at send time, never queued**.

**Server:**
- `badge_dirty(profile, due_at = now() + 2 s)` is upserted by cheap, exception-guarded triggers on:
  - a notice inserted, read or refreshed;
  - a message inserted (members except the sender);
  - a cursor advanced;
  - membership changes;
  - a game cancelled;
  - a message hidden.

  These triggers never fail the user's action.
- **A badge pass, serialised per account:**
  1. compute the count once;
  2. send the alerts queued for this pass with `badge` and the generation `g` (monotonic per account);
  3. send a **badge sync** `{t:"r"}` to every enabled device that got no alert in this pass and whose `badge_sent` ≠ count.
- The account stays dirty until every device has been sent the current count.
- **The heartbeat** (register at launch and foreground) returns `{badge, g}` and records what the app applied, so each device is re-based on opening.

**App:**
- It applies a badge only if its `g` is greater than the last applied one (Android, and iOS while the app runs).
- On opening and after every mark-read, it sets the badge from the heartbeat or count and removes delivered notifications whose target is read (R1: by `r`/`s`).
- On sign-out or switch: badge 0.

**Correction to Main v3 §7.3:** badge syncs are sent with **TTL 0**. APNs then attempts delivery once and does not store them, so a badge sync can never replace an alert stored for an offline iPhone (APNs keeps one stored notification per app). An offline phone corrects at the next alert or opening. See §3.8 for the documented basis and limits.

**Acceptance targets (Main v3 §7.4):**
- After opening: the badge = Bell + Messages within 2 s.
- Both phones online, a read on one:
  - the iPhone updates within 10 s;
  - the Galaxy within 60 s, best effort (battery optimisation).
- After reconnecting: correct within 10 s of the next delivered push, or at the next opening.
- Never a badge after sign-out or deletion.

### 3.6 Server side (Main; Main v3 §6.3 and §10, with the merged points)

**Migration 0124:**
- `push_devices`: installation id (unique), **device-secret hash**, profile, Expo token, platform, build, auth session id, last seen (heartbeat), `badge_sent`, `g_sent`, disabled (with the reason). Several per account. No client table access; only the RPCs in §3.1.
- `push_outbox` on the 0119 model (claim, attempts, next attempt, escalation, ticket, receipt, error code). **Unique keys:**
  - (device, notice, rev);
  - (device, match, seq);
  - (device, badge generation).
- Preferences: three columns, with `push_preferences` / `set_push_preferences`.
- **`claim_push_work(n)`** (`FOR UPDATE SKIP LOCKED`) re-checks at send time:
  - still unread **at the current rev**, or the conversation cursor still below the message;
  - the device's owner is the recipient, the device is enabled, its auth session still exists, and its **heartbeat is newer than 30 days** (O5);
  - the account is not closing or suspended;
  - the category preference;
  - no block between the recipient and the actor;
  - chat: `conversation_access`;
  - the chat throttle with its trailing send.
- `unread_counts_for(profile)`: badge = Bell + Messages.
- The badge pass of §3.5: dirty marking, per-account serialisation, generation `g`, badge syncs sent with **TTL 0** and `clear` carrying the revs read (R1).
- Account closing deletes devices and pending pushes **when closing starts**.
- New generic push texts (D10): three category texts plus the grouped-chat text; `push_text` / `push_text_booking` are no longer used for pushes. The in-app notice bodies are unchanged.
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
  | `InvalidCredentials` / `MessageTooBig` / `InvalidPushToken` / `MismatchSenderId` | no retry; alert (code only); deactivate where it applies |

  A receipt pass runs 15+ min after sending.
- A crash between Expo's answer and our record repeats at most one push per key; the collapse id makes the phone replace it.
- Alerts: priority **high**, default TTL; badge syncs: TTL 0 (§3.8). Within Expo's limits: 100 per request, 600 per second.
- Kill switch `PUSH_ENABLED` (off until activation); the Expo token is a server-only Vercel variable.
- Texts only from the fixed generic set (D10).
- Tokens are never logged.

### 3.8 Platform behaviour, verified: guaranteed versus best effort (Aux, 6 Dec, late night)
Checked against Expo's push documentation, Expo's `expo-notifications` SDK reference, Supabase's `signOut` reference, Apple's APNs documentation and DTS answers, and Firebase's message-type and lifespan documentation.

| Behaviour | Status | Basis | Consequence for the design |
|---|---|---|---|
| Expo delivery | **Best effort, at least once.** Duplicates are more likely than losses; an `ok` ticket or receipt is not device delivery; no SLA | Expo push docs | The unique outbox keys plus collapse/tag make duplicates replace on the phone. **The Bell and Messages remain the source of truth; push is never the only signal** |
| `collapseId` | Android: coalesces **in transit only** (FCM `collapse_key`). iOS: also **replaces a displayed** notification (`apns-collapse-id`) | Expo push docs | Use `collapseId` for both, plus **`tag`** on Android to replace a displayed one |
| `tag` (Android) | Replaces a notification already shown with the same tag | Expo push docs | Chat grouping and notice refresh on Android |
| `threadId` | Groups visually, replaces nothing. On Android it applies only to notifications shown by `expo-notifications` ≥ 58.1.1, not to FCM's own background display | Expo push docs | Use it for iOS grouping only; don't rely on it for Android |
| `badge` in a push | **iOS only**, and only if the user allowed badges | Expo push docs | Android badges come from the app (`setBadgeCountAsync`) and the launcher |
| Android `setBadgeCountAsync` | Returns `false` when the launcher has no badge support; the docs name no launchers | Expo SDK reference | **One UI numeric badge = best effort, to verify on the A17** ([V5]). The acceptance accepts a dot by user choice |
| APNs offline storage | **One notification per app per device** is stored; a later one (any type) replaces it | Apple docs and DTS | An offline iPhone receives only the **last** push. Badge syncs with TTL 0 so they never displace an alert. The Bell carries everything else |
| APNs expiration 0 | Delivery attempted **once, not stored**; it can still arrive with some delay | Apple DTS | Badge syncs use TTL 0; an offline phone re-bases at the next opening |
| FCM offline storage | Notification messages are collapsible (one per collapse key; at most **4 collapse keys** stored per device, which ones not determined). Non-collapsible data messages: up to 100, then all dropped. **No delivery-order guarantee** | Firebase docs | An offline Android phone can get only some alerts. Ordering is handled by `g`. The Bell is the source of truth |
| Android priority | `normal` may be delayed (Doze); `high` is needed for timely alerts. TTL 0 is "delivered immediately, best effort" | Expo push docs, Firebase | **High** priority for alerts; badge syncs high with TTL 0 |
| Android data messages to a killed app | Only a **data-only** ("headless") message runs the app's background task. The OS may not deliver some (Doze, or too many) | Expo SDK reference | **Alerts are sent as notification messages** (reliable OS display). Badge syncs are data-only, best effort (Samsung battery optimisation, [V4]) |
| iOS background wake (`contentAvailable`) | Requires the `remote-notification` background mode; delivery is throttled by iOS | Expo SDK reference, Apple | **Not used** for badges: iOS applies `badge` itself even when the app is closed |
| Token rotation | Rare; the old token becomes invalid | Expo SDK reference | `addPushTokenListener` re-registers |
| Supabase local sign-out | Clears the local session first, then a **best-effort** refresh-token revocation. Offline, the server keeps the session. Access tokens cannot be revoked before they expire | Supabase reference | §3.2: the session check does not cover an offline sign-out; O2, O4, O5 and O6 do |
| Dismissing delivered notifications | `dismissNotificationAsync` and `getPresentedNotificationsAsync` (Android ≥ 6.0) | Expo SDK reference | Tray cleanup on read, sign-out and switch, by key and version |

**To verify on the devices before acceptance** (cannot be settled from documents):
- [V4] Galaxy A17 with battery optimisation: delivery of data-only badge syncs to a killed app.
- [V5] One UI's numeric badge from `setBadgeCountAsync`.
- TTL-0 badge syncs on both phones.
- Duplicate and stale delivery under airplane-mode cycling.

### 3.9 Notifications, badges and connectivity cannot affect booking, cancellation or payment safety (Paul, 6 Dec, late night)

| Layer | Guarantee | Test |
|---|---|---|
| Database | Booking and payment transactions only **write the notice**, as today. The 0123 trigger runs at commit inside an exception handler with NOWAIT locks; a failure queues the notice or records it, and the booking or payment still commits. Badge-dirty triggers are exception-guarded upserts. **No push or badge work runs inside a booking or payment transaction.** The exclusion constraint and one-transaction credit/booking rules are untouched | 0123 failure injection (booking committed); 0124 dirty-trigger failure (action committed); the existing booking-safety suites unchanged and green |
| Sender | Runs after commit in its own route; it reads, it never writes bookings or payments | sender tests with booking tables read-only |
| App: reserve, cancel, pay | Their flows do not read counts, Realtime, push state or the badge. The **strict** connectivity check immediately before sending and the retry token (`client_token`) are unchanged. The offline display fix (§5) changes only the warning and paused reads | existing reserve/cancel/pay tests unchanged; new tests: offline display states never relax the strict pre-send check |
| App: taps and links | Opening a push only **navigates** to a screen. It never reserves, cancels, pays, accepts or marks anything. The payment-return route (`payment-return`) is not a push destination | routing tests: no action call on open |
| App: Realtime and badge handlers | Invalidate reads and set the badge only; no writes besides mark-read | handler tests |
| Load | The push worker and badge passes are serialised per account and rate-limited; Expo rate limits (600/s, 100 per request) are respected by the sender | sender tests |

## 4. App 0.8.0 contents (Aux; one native release)

| Item | Section |
|---|---|
| `expo-notifications` and its config plugin; `POST_NOTIFICATIONS` allowed; three Android channels; iOS push entitlement | §3 |
| Permission flow; Profile → Notifications with three switches | §3.3 |
| Ownership: installation id and device secret, forget before sign-out, offline forget retried on reconnect and at launch, offline sign-out warning, re-bind on sign-in, tray and badge cleanup, the `p` guard, token rotation, deletion | §3.2 |
| Tap routing with the account guard; foreground suppression | §3.3 |
| Badge: heartbeat re-base, generation check, set and clear; delivered-notification clearing by key and version; Android headless task for badge syncs | §3.5, §3.8 |
| Read rules: every notice read only when its content was on screen (not just the screen open); Activity marks seen rows only; highlight; counters on reconnection; last counts kept on failure; privacy-safe diagnostics | §2.1–2.2 |
| False offline on reopening | §5 |
| Android status-bar strip on the tab pages | §6 |
| Photo flows rechecked against 0117 with uploads on | §7 |
| R1–R3: version-safe marking and clearing; foreground-only timers; one channel, folded reads, bounded retries | §2.3 |
| Version **0.8.0**: new runtime, so the 0.7.0 builds keep OTA 2 and never receive 0.8.0 code | — |

**Estimate:** about 4 working days of app work plus one build cycle (push about 2 days; sync, preferences and the read rules about 1.5 days; offline and status bar half a day), after the root cause is confirmed and the plan approved.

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

**Dependencies, explicitly:**
- F2 needs F1;
- F3 needs F2;
- F6 needs F1–F5;
- F7 needs F6;
- F8 needs F7, plus the public-pilot gate (legal pages, production roll-forward).
- **Not** dependent on 0.8.0, push, 0123 or 0124: photo activation is server configuration, and the 0.7.0 app handles every answer.
- **Current blocker:** F1, Paul's Vision billing decision.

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
- Ownership: the §3.2 test list.
- Non-interference: the §3.9 tests (offline display states never relax the strict pre-send check; push open performs no action).
- Offline: the three reopening paths no longer show; a real loss still shows; booking, cancel and pay guards unchanged.
- Status bar strip.
- **Every existing suite stays green** (1,830 tests today), notably: chat read-through, counts, Messages inbox, Realtime, booking safety, account isolation and the photo flows.

## 10. Acceptance criteria (0.8.0 device session: Galaxy A17 + iPhone 11), revision 4

The criteria are split by what we control.
- **Part A** is our application's behaviour, and every item must pass.
- **Part B** is operating-system and provider behaviour, which is best effort by design (§3.8). It is measured and recorded against targets, and a miss is a defect only when our server or app is shown to be at fault, judged by the send log and the Connection log.

### 10A. Guaranteed application behaviour (must pass)
| Area | Criterion |
|---|---|
| Server sends | For each event kind (§3.1), our server issues exactly one send per (device, notice, version) or (device, conversation, seq), within 10 s with the wake (70 s on the sweep only), as recorded in `push_outbox`. None for: the player's own actions, a muted category, a blocked actor, a removed player, a signed-out installation, a closing account |
| Generic texts | Every push text is from the fixed generic set (§3.6). **No name, message content, amount, sport, court, location, game date or time**, checked in the send log and on screen |
| Chat grouping (server) | Five messages in 1 minute → at most one alerting send per 30 s, plus one trailing send; the last send carries the newest count; none dropped. A message after a read → a new alerting send |
| Taps | Each kind opens its destination. A join request shows the requests section. Another account's payload opens Home only. Opening or receiving a push marks nothing read |
| Preferences | Each switch stops only its category's sends. The in-app Bell, Messages and Activity are unchanged with all three off. OS permission off → the app works and says so |
| In-app counters | Bell and Messages always equal the server's counts after an opening, a reconnection or SUBSCRIBED. A failed refresh never shows 0 |
| Badge when the app runs | After opening, and after every read made on this phone, the app sets the badge to Bell + Messages within 2 s (where the OS lets the app set a badge) and clears delivered notifications whose content was read (by version) |
| Read rules | The organiser on the game page with the request row off screen → the Bell keeps the request; scrolled into view → highlighted, then read. Activity with more notices than fit → only the rows seen lose their dot. Unknown kinds are never marked by a game page |
| Version safety (R1) | Marking an old version never clears a newer one: on the server, in the app cache and in a clear request |
| Foreground timers (R2) | Locking, switching apps or tabs, or scrolling away within 1 s of a notice appearing → it stays unread |
| No storms (R3) | 20 quick app switches and airplane mode cycles → one Realtime channel, folded reads, bounded retries (Connection log) |
| Website parity | The read-rules scenarios give the same unread state on the website as in the app |
| Accounts | Online sign-out, switch and deletion → no further sends to that installation (send log). On sign-out and switch: delivered notifications removed and badge set to 0 by the app. Another account's content never opens from a tap |
| Offline sign-out | The forget is sent on reconnect or at the next launch (send log shows sends stop after it); the 30-day lease applies; texts are generic |
| Booking confirmation | Exactly one confirmation per booking (database); amount and payment status in the app only; the tap opens the booking |
| Offline warning | 20 reopenings on Wi-Fi with no false warning; airplane mode still shows it and blocks reserve, cancel and pay |
| Status bar | Android Profile, Bookings, Courts, Games: nothing under the clock, at rest or scrolled, at the largest text size |
| Booking safety | All A20 §1 booking, cancellation and payment tests pass with push on, notifications arriving during the actions, and under airplane-mode cycling |
| Regression | A20 checklist §1–8 pass on 0.8.0 |

### 10B. Best-effort operating-system behaviour (measured against targets, recorded)
| Area | Target (not guaranteed) | Why best effort |
|---|---|---|
| Arrival on the phone | Within 10 s of our send, with the app in front, in the background and closed, on both phones | APNs and FCM delivery; Doze, Low Power Mode, Focus |
| Offline phone | On reconnecting, at least the most recent notification is shown | APNs stores one per app; FCM collapses and may reorder |
| Duplicates | None visible; a repeat replaces the earlier one | Expo's at-least-once delivery; replacement depends on collapse and tag support |
| Replacement and grouping | One visible notification per conversation, updated in place | iOS `apns-collapse-id`, Android `tag`; OS grouping rules |
| Badge from a push (iOS) | Equals Bell + Messages at send time | Applied by iOS only if badges are allowed; a late push can carry an older number until the next one or an opening |
| Badge on Android (A17) | A number equal to Bell + Messages, or a dot | Launcher support ([V5]) |
| Badge after a read on the other phone | iPhone within 10 s; A17 within 60 s; otherwise corrected at the next push or opening | TTL-0 syncs are not stored; Samsung may not run a closed app ([V4]) |
| Clearing delivered notifications on the other phone | Within 60 s on the A17 if its background task runs; on iPhone at the next opening | Background execution limits |

## 11. Outstanding defects and requirements register (revision 3)

| # | Item | Source | Owner | Section | Dependencies | Status |
|---|---|---|---|---|---|---|
| X1 | Bell badge missing once for a join request: **intermittent**, already read at 18:23 | A20 | Aux (+ Main website) | §2 | Main's corrected database investigation | Root cause pending; fixes planned |
| X2 | False "offline" warning on reopening (iPhone) | A20 and earlier reports | Aux | §5 | — (a Connection log screenshot is welcome) | Planned |
| X3 | **Android content under the status bar**: Profile at least; Bookings, Courts and Games share the pattern | A20 | Aux | §6 | a screenshot (at rest or scrolled) to confirm | Planned, 0.8.0 |
| X4 | No confirmation for pay-at-the-club and own-confirmed bookings | A20 | Main | §1 | — | 0123 planned |
| X5 | Native push, icon badges, cross-device sync, preferences | Paul | Main + Aux | §3 | APNs key, FCM key, Expo token, Vault secret (Paul); [V4]/[V5] on devices | Planned |
| X6 | Read rules: content seen, rows seen, exact version, foreground timers, bounded retries; website parity | Paul | Aux + Main | §2.2–2.4 | — | Planned |
| X7 | Ownership limits: offline sign-out window (generic texts until reopened online, at most 30 days) | Paul | Main + Aux | §3.2 | Paul accepts the stated limit | For approval |
| X8 | Admin interface usability (D9 website batch) | Paul's staging test | Main | Main's doc | — | Approved; in Main's candidate |
| X9 | **Profile-photo activation** | Paul | Paul + Main | §7 | (1) Vision billing protection: the 6b kill-switch decision; (2) Google Cloud project, API key and budget; (3) calibration on test images; (4) the 24-hour report rule; (5) privacy text and counsel; (6) staging switch; (7) device acceptance. **Not** dependent on 0.8.0 | Waiting on decision (1) |
| X10 | **Club management access in the native app**: a separate review track, not in 0.8.0 scope. The app stays player-focused; an authorised management entry is to be considered after Main's permission audit | Paul | Aux + Main | project doc "Club management access in the native app" | Main's permission audit (C8 multi-club, C9 roles) | Separate |
| X12 | **Security defect M1:** the app's player workflows ("Post a game" picker, booking details) show and can act on other players' bookings for staff and admin accounts | initial review of revision 3 | Aux (+ Main audit) | project doc "Security defect M1" | Paul's decision: fix in 0.8.0 (recommended) or a separate OTA | **Separate track**, not authorized |
| X11 | Launch items L1–L10 (legal pages, deletion, Apple revocation, store records, certificates, production roll-forward, Play testing, listing, age policy) | launch audit | Paul, Main, Aux | launch pack | various | Public-pilot gate, not 0.8.0 staging |

## 12. Points with Main (status, 6 Dec, late night)
| # | Point | Status |
|---|---|---|
| 1 | Bell data: Main v3's query (18:00–19:00 join requests: read time, marked together, queued) | **Open**: corrected investigation awaited |
| 2 | `join_request.actor_id` = the requester, readable by the recipient | **Confirmed** by Main (v3 §3.4); can be null if the requester's profile row was busy, in which case the row is matched by its notice instead |
| 3 | Website read rules: content seen (Option A agreed), exact version, foreground timers, counters, one channel (§2.4) | Option A **confirmed** (v3); R1–R3 parity **open** |
| 4 | Offline sign-out: the session check does not cover it (Supabase revocation is best effort). Device secret (v3), plus O2 retry on reconnect, the O5 30-day lease and closing-start deletion | Device secret **confirmed** (Main's proposal; Aux agrees); O5 and closing-start **open** |
| 5 | Payload `{t:"n"/"c"/"r"}` with `r` (rev) and `g` | v3 shapes **confirmed**; `r` **open** |
| 6 | Trailing chat send; no names in any push text (D9); chat texts | trailing send **confirmed** (v3); texts **open** until Paul approves D9 |
| 7 | Send-time re-check at the current rev | **Open** |
| 8 | Badge syncs with TTL 0 (§3.5, §3.8) | **Open** (replaces v3 §7.3's accepted trade-off) |
| 9 | Alerts as notification messages on Android (O8 not adopted) | **Open** (v3 assumed data messages checked before display) |
| 10 | Three preference columns and RPCs | **Confirmed** (v3 D6) |
| 12 | Fully generic push texts (D10), replacing `push_text` for pushes | **Open** |
| 13 | M1 audit: staff-wide `bookings`/`payments` reads, the staff path in `cancel_booking`, `matches` read policies | **Open** (separate track) |
| 11 | Sequence and effort (§8) | v3 sequence merged; **open** for a final nod |

## 13. Questions for the independent review (ChatGPT)
1. Are the read rules (§2.2–2.4) sufficient to rule out marking unseen content, on both clients, including races between a refresh and a timer?
2. Is version safety (R1) complete across the server, the app cache, delivered notifications and badge syncs?
3. Do R3's limits prevent duplicate channels, overlapping reads and retry storms, including on rapid foreground and background changes and account switches?
4. **Ownership (§3.2):** do O1–O7 bound the offline-sign-out window acceptably? Is the device secret sound (storage, guessing, replay)? Is the 30-day lease right? Should O8 or O9 be in the pilot?
5. Can the outbox, its unique keys, the trailing send, receipts, TTL-0 syncs and crash safety produce duplicates, lose an alert, or leave a badge permanently wrong?
6. Are the platform statements in §3.8 accurate, and is anything marked "guaranteed" actually best effort?
7. Is the offline fix (§5) unable to weaken the strict pre-send checks? Is §3.9's non-interference complete?
8. Privacy: payload IDs, the fully generic lock-screen texts (D10), diagnostics fields, store declarations.
9. Is the sequence (§8) correctly gated, and is anything missing from the register (§11)?

## 14. Ownership
| Part | Owner |
|---|---|
| 0123, 0124, sender, health checks, website read rules, D9, runbook, review pack for the backend | Main |
| App read rules, offline fix, status bar, push, badges, routing, sync handling, diagnostics, app tests, device checklist | Aux |
| Decisions, credentials, authorizations, device testing | Paul |
| Independent review | ChatGPT |
