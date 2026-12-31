# 0.8.0 notification privacy and navigation (Aux, overnight 7→8 Dec; WS8, WS9)

## Sources

- **Server:** Main's `0124_push_infrastructure.sql` as integrated in #357 `2a5a59b9`:
  - `push_text` (the only words that can reach a lock screen);
  - `claim_push_work` (who gets what, and when a queued push is dropped);
  - `push_category`.
- **App:** `lib/push/payload.ts` (`parsePush`, `pushTarget`), `lib/push/taps.ts`, `lib/push/PushRoot.tsx`, and each destination screen's own read.

No real push was sent. Physical-device behaviour is unverified until session B is authorized.

## Principle

A push says only that something happened. It never says what happened.
- The payload carries opaque identifiers only.
- Opening a push only navigates.
- Every destination screen loads its content with the current session's own token, through the same owner-checked reads as any other visit.
- The payload is never authorization.

What a lock screen can show, for every type: the title **"MatchSlot"**, plus one of four sentences:
- "You have a new message."
- "You have new messages."
- "You have a game update."
- "You have a booking update."

Plus the icon badge count (Bell + Messages).

## Matrix

| Event (notice kind) | Payload `data` (not shown on screen) | Lock screen | Destination | Authorization on open | Access revoked before delivery (server) | Access revoked after delivery (app) | Tests |
|---|---|---|---|---|---|---|---|
| Chat message (`c`) | `v, t:"c", m` (game id), `s` (message seq), `p` (recipient id), `g` | "You have a new message." / "…new messages." No sender, no text | `/chat/[m]` | the chat screen reads membership and messages with the current session (`conversation_access`) | skipped: `no_access` (removed, left, game cancelled), `preference`, `read`, blocked sender (`push_chat_unread` excludes blocked), session gone, account closing or suspended, older than 24 h | the chat screen's "not available" state; nothing of the conversation shown | pushPayload, pushTaps, chat (access states), readRulesScreens |
| `booking_confirmed`, `booking_changed`, `booking_cancelled` | `v, t:"n", id, r, k, b` (booking id), `m` (game id, if any), `p, g` | "You have a booking update." No club, court, time or amount | `/booking/[b]` (also a game's booking); without `b`: Bookings | `my_booking`: the caller's own booking only (`player_id = auth.uid()`), else not found | skipped: `read`, `newer_rev`, `preference`, `not_owner`, `gone` | another account or a deleted booking: "not found", nothing shown | notificationDestinations, pushPayload |
| `booking_cancelled_platform` | as above | "You have a booking update." | Bookings | own list | as above | own list only | pushPayload |
| `join_request`, `join_accepted`, `join_declined`, `player_removed`, `player_left`, `player_joined`, `match_cancelled`, `match_full_waiting`, `booking_moved`, `booking_unlinked`, `court_resolved`, `court_lost` | `v, t:"n", id, r, k, m` (game id), `b?`, `p, g` | "You have a game update." No names (requester, organiser), no game details | `/game/[m]` (join_request: requests in view) | the game screen reads with the current session; a private game the player is not in is "not available" | skipped: `not_member` (games category), `hidden`, `blocked` (actor ↔ recipient), plus the general rules | "not available"; no roster | notificationDestinations, gameErrors, gameState |
| Sync (`r`) | `v, t:"r", p, g, badge, clear[]` (notice ids and revisions, or game id and seq) | nothing (silent); the badge | none | n/a | n/a | applied only if `p` is the signed-in account | pushTray, pushLifecycleSequences |
| Payment, refund, moderation, reports, phone numbers | no push kind exists | — | — | — | — | — | push_category has no such kind; push_text returns no text for it |

Notes:
- `p` (the recipient's own account id) and the ids in `data` are not shown on the lock screen.
- They are visible to anything that can read the device's delivered-notification store.
- They identify, but disclose nothing without that account's session.

## Situations (WS8)

| Situation | What happens | Where it is enforced |
|---|---|---|
| Queued before logout, delivered after | The server drops it (`session_gone`): the device's session no longer exists. If it was already in flight, a tap opens Home and shows nothing (`p` is not the signed-in id). The sign-out sync clears the tray and the badge. | 0124 `claim_push_work`; app `pushTarget`; PushRoot sign-out effect |
| The device switched to another account | The device row now belongs to the new account. The old account's queued items are dropped (`not_owner`). A delivered old push opens Home and shows nothing. | 0124; app O7 |
| Removed from a private game | Game notices are dropped (`not_member`); chat pushes are dropped (`no_access`). A delivered push opens the game or chat, and the screen shows "not available". | 0124; screens |
| Conversation becomes inaccessible | As above (`no_access`); a later tap shows nothing of it. | 0124; chat screen |
| Booking cancelled | A new revision replaces the earlier push (`collapse n:<id>`). Opening shows the booking's current state. | 0124 revisions; booking screen |
| Account deleted | Closing accounts get nothing (`closing`). Deletion removes the device registration (0124 trigger). A delivered push opens Home. | 0124 |
| Opened long after creation | The server stops trying after 24 h (`expired`, TTL 86 400 s). Opening reads current state; a deleted resource shows "not available". | 0124; screens |

**Observation for Main (not a defect):**
- `player_removed` is in the games category.
- Once removed, the player is no longer a member, so its push is always dropped (`not_member`).
- The player still sees it in the Bell.
- If removal should reach the phone, it needs an exception. That is a product decision.

## Navigation (WS9)

| Case | Behaviour | Test |
|---|---|---|
| Foreground | Banner suppressed for the chat or game on screen. Otherwise shown, and counts refreshed. | pushLifecycleSequences, pushDiagnostics |
| Background, warm start | Navigates once per response key (identifier + action + date). | pushTaps |
| Cold start | Waits until the session is known (not "loading"), then handles the launching response once and clears it. | pushTaps, PushRoot |
| Same notification tapped twice, or listener + cold start | Handled once (`tapKey`). | pushTaps |
| Several notifications | Each navigates to its own destination; React Navigation pushes them in order. | pushTaps |
| Old booking | The booking screen shows its current status. | notificationDestinations |
| Deleted game | The game screen shows "not available". | gameErrors |
| Invalid or malformed ids | **New (overnight):** non-UUID ids never become route parameters. Chat → Home; booking → Bookings; game → Bell. | pushPayload WS9 |
| Unknown event type | The Bell. | pushPayload |
| Unauthorized resource, or ownership changed between receipt and opening | The destination's own owner-checked read shows nothing. | m1OwnerReads, notificationDestinations |
| Received while logged out | Home. **No deferred navigation:** the tap is not saved to be opened after the next sign-in, so a later sign-in or account switch can never reach a stale destination. | pushPayload O7 |
| Sign-in, then deferred navigation | Not implemented (by design, above). | — |

**Unread rules, rechecked:**
- Receiving marks nothing read (O7, pushTray).
- Home marks no conversation read.
- An inaccessible conversation marks nothing.
- Mark-read covers only rows that were visible.
- The cursor follows the newest seen seq, not the newest received.
- Leaving before content is visible marks nothing.

Tests: readRulesIntegration, chatMarkRead, readRulesScreens, homeActivityBell. All pass in the overnight unit run.
