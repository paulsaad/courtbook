# Native notifications, unread state, destinations and push readiness (E15–E19; 7 Dec 2026, Aux)

**Levels:** U unit, C component (mocked server), J local database, D device. Remote push is **off**. No real push was sent and no Firebase project exists.

## E15. Home Bell and Messages

| Rule | Where | Evidence |
|---|---|---|
| Messages = chat activity; Bell = every other notice kind | `lib/activity.ts useUnreadCounts` (one read, two numbers; `match_message` excluded from the Bell, as in the server's `push_unread_count`) | `homeActivityBell` C, journeys `messaging-counters` J |
| Opening one never clears the other | each screen marks only its own content (read rules below) | `readRulesScreens` C, `messaging-counters` J |
| 0, 1, many, large counts | `badgeText`: nothing at 0, "99+" above 99 | U |
| Before any answer there is no number (never a guessed 0); a failed read keeps the last valid counts | `countsReliability` | C (6 cases) |
| New messages or notices while open; Realtime bursts | folded reads: at most one in flight plus one follow-up | `countsReliability` "burst of 10 → 2 reads" |
| Account switch, sign-out, re-authentication | the cache is cleared on owner change; `accountIsolation` includes counts | C (25) |
| Header placement ("not floating too high") | icons sit in the Home header row (`components/ActivityBell.tsx`) | **D**: A20 checklist item, Galaxy A17 and iPhone 11 |

## E16. What "read" means

- **A notice (Bell)** is marked read only when the content it is about has been on screen. The rule is at least half visible, for 1 s, with the screen focused, the app in front and the same account (`lib/seenTracker.ts`, Paul's option A, 6 Dec).
- **A chat** is read up to the highest message number that was on screen during this visit (`chatMarkRead`). A newer message stays unread. The server answers `stale` and the cache update is exact.

| Brief case | Covered by |
|---|---|
| Mounted but not visible | `seenTracker` "opening marks nothing" |
| Transition interrupted, or another screen on top | `chatMarkRead` "chat not focused" |
| Backgrounded or device locked | R2 "app in the background" |
| Opened and immediately closed | "scrolled away before 1 s" |
| New notice during a read | R1 version safety |
| Multiple pending requests | R3 single flight |
| Failed or retried acknowledgement | R3 2, 8 and 30 s, then stop |
| Account switch during the call | "another account's cache is never touched" |
| Chat open but inactive | "not focused" |
| An older request never acknowledges a newer message | exact (id, rev) pairs; `stale` |

Main's #318 refines which zone marks each kind on the website. The app's zones are already per region. Re-check against #318 when it lands in `cand/080-2`.

## E17. Destinations, per kind

The specification is `mobile/__tests__/notificationDestinations.test.ts` (snapshot of all 19 server kinds × 4 id combinations, for the Bell and for a push tap).

**Summary:**

| Kind | Bell row | Push tap |
|---|---|---|
| `match_message` | the chat | the chat (chat pushes are type `c`) |
| game kinds (`join_*`, `player_*`, `match_*`, `court_*`, `booking_moved`, `booking_unlinked`) | the game | the game (`join_request` adds `focus: requests`; the requests section is already near the top) |
| `booking_confirmed`, `booking_changed`, `booking_cancelled` with only a booking id | the booking | the booking |
| the same kinds with only a game id | the game | the game |
| `booking_cancelled_platform` | Bookings | Bookings |
| `photo_*` | Profile (the state is read from the server) | not pushed (not in `push_category`) |
| unknown kind with a game | the game | the game |
| unknown kind, no id | not a link | the Bell |

**Authorization:** a destination never grants access. Every screen re-reads under RLS: chat for members only, M1 owner-only bookings, and deep-link safety (27 cases).

**Rejected safely, opening Home:** malformed payloads, another account's payload, signed out, over-long or empty ids, version ≠ 1 (test above).

**Inconsistency found (B10, decision needed, nothing changed):**
- A booking notice that carries **both** a game id and a booking id opens the **game** from the Bell (0115 decision: "a booking notice of a game opens the game"). A push tap opens the **booking** (0.8.0 plan §3.3: "booking kinds open the booking").
- With neither id, the Bell opens Bookings and a push opens the Bell.
- **Recommendation:** the game for both. The game page shows the court state and the organiser's choices, and links to the booking.

## E18. Push client readiness (remote delivery off)

| Item | State | Evidence |
|---|---|---|
| Permission asked in context, never at launch | `lib/push/prompt.ts` (after a booking or a joined game) | C |
| Denied, later enabled, revoked | Notifications screen: "Open settings"; the permission is read again on return to the app | `pushScreens` C |
| Token registration, rotation, reinstallation, multiple accounts on one device, sign-out, deletion | binding with a per-device secret, rotation, forget on sign-out kept across a restart; account closing stops registration | `pushLifecycleSequences`, `pushDevice`, `pushRegisterNow`, isolation races (#304) |
| Invalid or duplicate tokens | the server binds by installation; one row per device | Main's 0124 |
| Environment isolation | separate app IDs and Expo projects per variant; the Firebase file is checked per environment (`check-firebase`); staging tokens are bound in the staging database only | doctor, `check-firebase` 8 |
| Android channels | messages, games, bookings; descriptions added (#302) | N1–N14 prebuild |
| Lock-screen privacy | generic texts only: "You have a new message.", "You have a game update.", "You have a booking update." (0124 `push_text`). No sender or message text | Main's SQL, checked 7 Dec |
| Notification icon | proposed, **inactive** until independent visual review and Paul's approval | artwork gate |

## E19. Harness and device checklist

- **Local harness:** the push diagnostics panel (test builds only; #302) sends synthetic payloads through the real handlers. The release bundle check proves it is absent from store builds (`check-release-excludes`: PASS on candidate 4). The destination table above runs in jest without Firebase.
- **Device checklist** (for when push is configured; Galaxy A17 + iPhone 11): see `docs/native/DEVICE-ACCEPTANCE.md`, level 2, section P.
