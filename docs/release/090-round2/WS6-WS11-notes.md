# Round 2 — WS6 to WS11: evidence and conclusions (Aux, 16 Dec)

All runs local: Jest (mocked native modules) or a disposable local 0.9.0 database (schema `ae0d9b04` + club090 fixture).
No device, emulator, build or staging access. Nothing here is native or device evidence.

## WS6 Map

| Case | Evidence | Result |
|---|---|---|
| zero clubs | round 1 C8 tests | map of Lebanon, list below |
| one club | `courtsMap` WS6 "one club" | one marker |
| invalid coordinates (NaN, 0/0, outside Lebanon) | WS6 test | not drawn, still listed with a note |
| filter changed during load | existing test | the map remounts on the new filter; no stale markers |
| List↔Map 10 times | WS6 test | 10 mounts, no late failure, no leaked timer |
| style unreadable / refused host | WS6 test | list + note + Try again |
| offline → online | WS6 test | "offline" note; remount when back |
| **native map view throws when created** | WS6 test, `test.failing` on #502 | **F-R2-MAP-1 (medium): the whole Courts screen fails, every time Map is remembered.** Fixed on `aux/090-ota-3` `21e57b4d` (error boundary around the map only → existing fallback) |
| provider initialisation failure vs tile failure | code: `mapHealth.ts` phases; probe every 30 s counts drawn features | distinguished: init/style → `style`; nothing drawn by 20 s → `timeout`; drawn then empty → `stopped` |
| background during the first 20 s | code reading (`mapHealth.ts:59`, `ClubMap.tsx` timer) | **F-R2-MAP-2 (low):** the 20 s load timer keeps running in the background on Android; returning after it shows "couldn't load the map" with Try again although nothing failed. Recoverable in one tap. Device check M4. Not changed |
| viewport | code reading (`ClubMap.tsx:41–52`, Courts `key`) | kept while the Courts tab stays mounted (opening a club and coming back); reset to "all clubs" on any filter change and on List→Map (the map remounts). Matches the design; recorded |
| permission changes (Near me) | existing tests (`origin` effect) | Near me on → recentre on the person; off → all clubs |
| demo coordinates | Main #486: SQL prepared, not applied | needs Paul's approval (A3) |

"Do not claim successful native rendering without evidence": none is claimed. Drawing on the phones remains checklist M1–M4.

## WS7 Authentication and account lifecycle

| Area | Evidence | Result |
|---|---|---|
| data of a previous account (A→B, A→B→A, sign-out with reads in flight) | `accountIsolation` (7 features, through the real SessionProvider), `session` 13 tests | nothing of A shown or cached; a late answer never reaches the next session (generation, not user id) |
| things kept on the phone | inventory (this round): pending reservations `courtbook.*<userId>`, desk payments `deskScope(account, club)`, welcome flag per user, desk club selection dropped on account change; device-wide only: push-prompt dismissed, coarse location consent | every per-person record is keyed by account; nothing personal is device-wide |
| **staff removed while the app is in the background** | new `localdbRevokeBackground` (real live poller + real desk client, local DB) | 0 requests while backgrounded; on return one request, refused, the screen is told; a fresh membership read has no club. 1/1 |
| expiry / refresh / revocation | `session` tests: a token refresh keeps the cache; SIGNED_OUT from the server clears it | correct |
| closed elsewhere | `session` + `accountClosing` | signed out; records removed or a retry marker left |
| sign out everywhere | code: the app never relies on `scope: "global"` (it reported success without revoking, 27 Nov); local sign-out + server lock-out | as designed |
| Google / Apple / Apple linking / duplicates | round-1 tests unchanged (#502 moved only the Apple card) | no change this round |
| F-C4-1 (low, known) | single-flight key without account | still recorded |

## WS8 Messaging

New `localdbChatEndurance` (3 rounds, seeds 808–810, ~42 s each, local DB): 5 phones (organiser, 3 players, one
player on two phones), every request delayed 0–400 ms before and 0–600 ms after the database (answers reordered),
15 % of sends lose their answer after the commit (retried with the same id), 5 % fail before; 1,150-message history.

| Round | messages sent | lost answers | retries | reads | stale answers not applied | violations |
|---|---|---|---|---|---|---|
| 1 | 82 | 18 | 24 | 480 | 9 | 0 |
| 2 | 80 | 13 | 16 | 492 | 19 | 0 |
| 3 | 80 | 11 | 14 | 500 | 14 | 0 |

- M1 each id stored once · M2 "sent" ⇒ stored · M3 every phone's copy = a fresh read · M4 no message disappears ·
  U1 two phones marking read out of order: the marker never goes back (1230 → late 1180 → stays 1230, unread false) ·
  C1 organiser cancels mid-chat: next send refused and stores nothing, reads answer "no access", no crash.
- **Control:** without the stale-answer rule (`newerOrSame`), M4 fails (14 disappearances in one round).
- **F-R2-WS8-1 (info):** a full reload shows the newest 1,000 messages (5 × 200). Older ones are not reachable on the
  phone, and when a later full reload moves that window, the oldest drop off the top. By design (`chat.ts` PAGE ×
  FULL_PAGES); pilot chats are far smaller.
- **Unread polling (F-C9-1, 1.75×):** not changed. Measured cost: one extra `unread_notice_counts` call per ~minute per
  signed-in phone in the foreground (C9: 35 calls / 10 min where 20 were designed). A fix touches every screen's
  hook wiring; the benefit at pilot scale is negligible. "Fix only if demonstrably safe and beneficial": not met.
- Push stays off (build and OTA guards; server `push_delivery` off).

## WS9 Performance (measured; `WS9-perf.json`, `WS9-chatrows.json`)

| What | Size | Time (Node, this workspace, median) | Growth |
|---|---|---|---|
| merge a 20-message poll into the chat | 200 / 1,000 / 5,000 shown | ≤ 1 ms | linear |
| build chat rows (day separators, runs) | 50 / 200 / 1,000 / 1,230 | 13.9 / 21.1 / 102 / 169 ms | linear, ~0.1 ms per message |
| the same with each day label computed once (comparison only, identical output) | 50 / 200 / 1,000 / 1,230 | 5.9 / 7.1 / 34 / 47 ms | 3× less |
| desk calendar, every court's cells and summary | 12 courts × 10 / 30 / 60 bookings | 1 / 1 / 3 ms | linear |
| full chat reload, 1,230 messages | — | 5 calls, 1,000 shown | — |
| requests per screen (round 1 C9) | 10 screens | background 0, after close 0 | — |

- **F-R2-PERF-1 (low):** chat rows recompute every day label three times per message (12 time-zone formats per
  message); it runs on every new message. A phone's JavaScript engine is slower than Node, so a 1,000-message chat may
  take a few hundred ms per update. Pilot chats are tens of messages (≈ 14 ms here). Optional change measured above;
  **not** put in the candidate (not needed for the pilot; no speculative change).
- No duplicate requests found beyond F-C9-1; no new dependency; nothing optimised.

## WS10 Accessibility

- Contrast recomputed for 20 token pairs (WCAG formula): every text pair ≥ 4.5:1 except `disabled` (2.5:1, disabled
  controls only, exempt) and `emptySlot` (4.35:1, a graphic: needs 3:1). Two comment claims are wrong but pass:
  danger on dangerSoft is 5.76 (comment says 6.6); emInk on cedarSoft 8.61 (comment 8.9). `ink3` on `cedarSoft` would
  be 4.47 (just under): not found as a text pair in the screens read; checklist A6.
- Round 1 C7 (39 screens × render): 0 unnamed controls; every text field inside a scrolling or keyboard-aware
  container; covers hidden behind modals on both platforms (`a11yCover`).
- Device-only (cannot be proven here): screen-reader order, Android back, iOS edge-swipe, real large-text wrapping,
  safe areas on the A17 and iPhone 11. → checklist A1–A6.

## WS11 Pilot isolation

- New `pilotIsolation`: 8 app identities (MatchSlot and CourtBook, staging and live, three look-alikes, none) × 7
  address shapes, through the real `lib/supabase` module: **56/56**. A native app connects only to its own project;
  everything else is built on `https://connection-blocked.invalid` and the reason is shown. No staging identity can
  reach the live project. **Control:** with the guard removed, 43 of 56 fail.
- Release excludes, build guard and OTA guard: unchanged since round 1 (C10) and re-run in WS14.
- Test screens and sample data exist only in development/emulator bundles (`check-release-excludes.sh`, WS14 run).
- No production access was used or needed.
