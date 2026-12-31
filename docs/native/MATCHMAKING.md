# Matchmaking and chat — D11–D14 status (Aux, 7 Dec)

Test levels: **J** = journey (real screen + real local database, stage `080int`); **U** = unit/component; **S** = server test in `supabase/tests` (Main's). Nothing here was run on staging or a device.

## D11 Matchmaking lifecycle — verified (local)

| Case | Evidence | Result |
|---|---|---|
| Post, join, ask/accept/decline | `matchmaking.journey`, `matchmaking-post.journey` (J) | pass |
| Withdraw a request | L-1 (J) | pass: row gone, "Ask to join" back |
| Stale screen, game cancelled meanwhile | L-2 (J) | pass: database refuses; a non-player can no longer read a cancelled game, so the screen says "isn't open any more" |
| Stale screen, last place taken | L-3 (J) | pass: refused, one accepted player |
| Game already started | L-4 (J) | pass: no Join; direct RPC refused |
| Organiser accepts while player withdraws | L-5 (J) | pass: one consistent final state |
| Pay-at-club "no court booked" confirmation | L-2/L-3 answer it (J) | shown before every join on a game without a court |

Open: B5 waitlist and B6 automatic expiry of unanswered requests are product decisions (TRACEABILITY.md), not defects.

## D12 Levels per sport — implemented (server + app)

- Server: `player_levels (profile_id, sport, level 1–10)`, written only by RPC; games carry `level_min/level_max`, validated (`bad_level_range`). Groups: 1–3 beginner, 4–6 intermediate, 7–10 advanced (0041).
- App: `@shared/levels` (`rangeLabel`, `fitLabel`); the game screen shows the range and "Your level" fit.
- **Proposal (needs Paul):** none required for 0.8.0. If Paul wants different scales per sport (e.g. padel 1–7), that is a server change for Main plus a guide version bump (`guide_version`), not an app-only change. Recommend: keep 1–10 for launch.

## D13 Chat reliability — verified (local)

| Case | Evidence |
|---|---|
| Send, duplicate tap, retry, offline queue | `messaging-send`, `messaging-offline` (J), `chat.test` (U) |
| Counters and read state | `messaging-counters` (J), `seenTracker.test` (U) |
| Block, delete, long thread, typing | `messaging-block`, `-delete`, `-long`, `-typing` (J) |
| Notice → chat, very long sender name | CH-1 (J) |
| Organiser removes a player (`remove_player`) | CH-2 (J): database refuses their messages; their chat closes and hides history; others keep it |
| Cancelled game | CH-3 (J): nobody can write; chat says cancelled |

## D14 Chat polish — device-only items, deferred to L2 session C (DEVICE-ACCEPTANCE.md)

Keyboard overlap on small screens, scroll-to-latest after the keyboard opens, long-name truncation in the header, and timestamp grouping are visual and are covered only by component tests (`chatKeyboard.test`) here. They need the Galaxy A17 and iPhone 11. No code change proposed until a device shows a defect.
