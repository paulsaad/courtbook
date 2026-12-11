# Removal notification (WS5) and time labels (WS6): proposals (Aux, 8 Dec)

Both are proposals. Neither changes the frozen 0.8.0 interface without Paul's approval.

## WS5: "removed from a game" push

**Today (#362).** `player_removed` and `join_declined` create the in-app notice (the Bell) correctly. The push is dropped by `claim_push_work` as `not_member`: the membership check applies to all game notices, and a removed or declined player is by definition not a member (W6).

**Proposal for Main (server, one condition):** in `claim_push_work`, for `player_removed` and `join_declined` only, replace the membership check with "the notice is this profile's own, and the match still exists". Every other check stays: owner, session, preference (games), blocked, hidden, 24 h expiry, read, newer revision.

**Privacy and destination (checked on #362):**
- **Lock screen:** the fixed games text from `push_text`: title "MatchSlot", body "You have a game update." Nothing about the game, the club or the organiser.
- **Tap:** the payload carries only ids. The app opens `/game/<m>` (`pushTarget`). The game screen asks the server again (`match_detail`). A removed or declined player gets the game only while it is open and joinable (0067: "only while joinable"). A private or closed game answers null, and the screen shows "This game isn't open any more, or isn't available to you." Nothing private is reopened. Names stay hidden unless the player is accepted.
- **No duplicates:** one notice per removal (0074 `remove_player` refuses anyone not accepted: `not_accepted`). The outbox is unique on (installation, notice, rev). The collapse key is `n:<notice id>`. A player removed, re-accepted and removed again gets a new notice, which is correct.
- **App change needed:** none. If Paul prefers the Bell as the destination for these two kinds (no game screen at all), that is a two-line `pushTarget` change with tests, held back until approved.

## WS6: time zones on screen

**Audit (`__tests__/timeLabels.test.ts` fails if a new one appears):**

| What | Zone today | Where |
|---|---|---|
| Court times, booking times, hold and cancellation deadlines | **Club (Asia/Beirut)** | booking, pay, club, bookings, games (`formatInTimeZone`, `hhmm(…, tz)`) |
| Hold countdown | none (relative) | pay screen |
| "Checked 2 min ago" | none (relative) | `lib/freshness.ts` (under 5 min) |
| "Times as of 16:05", "as of" on bookings, booking and Find a game | **Phone** | `lib/freshness.ts`, `app/(tabs)/bookings.tsx`, `app/booking/[id].tsx`, `components/game/FindAGameScreen.tsx` |

A phone set to another zone (a visitor, or a phone left on Europe/Paris) can show "Times as of 15:05" beside a 16:00 court, both meaning the same instant.

**Recommendation (reviewer's, implemented as `lib/timeLabels.ts`, not used by any screen yet):**
- Under an hour: relative ("Updated just now", "Updated 2 minutes ago"). No zone is involved, so nothing can be mislabelled.
- Older, or offline: the Beirut clock. " Beirut time" is added only when the phone's zone would show a different clock at that instant (DST-aware). A phone in Lebanon reads exactly as today.
- An unknown zone name is always labelled.
- Deadlines stay absolute and in club time, as today, because the countdown already gives the relative view.

Tests: 8, covering summer and winter, other zones, same-clock zones, DST edges, an unknown zone, plurals, a clock that went backwards, and offline. Adopting it means replacing the four phone-zone clocks with `updatedLabel`. That is one small change per file, and the audit test then expects none.
