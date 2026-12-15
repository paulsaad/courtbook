# Native performance matrix: 1 to 500 clubs (B4–B6; 7 Dec 2026, Aux)

**Level:** jest renderer against the **local database** (real PostgREST, real SQL), one screen per fresh app process. These are **not phone measurements**:
- times are relative and come from one machine;
- "elements" are counted with a FlatList stand-in that draws every row, where a phone draws only the visible ones.

Bytes and request counts are exact.

- **Dataset:** `e2e/perf/seed-perf.sql`: N clubs × 6 courts, a 300-booking history, 60 open games, a 30-player game, 500 Bell notices and 200 chat notices.
- **Run:** `bash mobile/e2e/perf/run.sh <clubs> <label> <stage>`.
- **Results:** `mobile/e2e/perf/results/2026-12-07b-*.json`.

**Columns:** requests / kB / time to usable content (ms) / time until every request has answered (ms).
- **slots** = before today's branch.
- **after** = `app/080-slots-contract`.
- Stage `0126slots` has both server proposals; `080int` is Main's real candidate without them.

| Clubs | Home before → after | Courts before → after | Club page before → after |
|---|---|---|---|
| 1 | 7 / 330 kB → 7 / 90 kB | 5 / 243 → 5 / 232 kB | 10 / 88 → 10 / 84 kB |
| 10 | 7 / 924 kB → 94 kB | 838 → 800 kB | 88 → 84 kB |
| 50 | 7 / 3,570 kB, idle 1.4 s → 113 kB, 0.4 s | 3,486 → 3,328 kB, 2.4 → 1.9 s | 88 → 84 kB |
| 100 | 7 / 6,877 kB, idle 2.5 s → 136 kB, 0.4 s | 6,796 → 6,487 kB, 3.9 → 2.7 s | 88 → 84 kB |
| 500 | 7 / 33,384 kB, idle 13.7 s → **136 kB, 0.45 s** | 33,296 → 31,783 kB, 18 → 15.6 s | 88 → 84 kB |
| 100, **without** the server proposals (080int) | 6,877 → 136 kB | 6,796 → 6,487 kB | 144 / 6,858 kB → **137 / 66 kB** |
| 500, **without** the server proposals (080int) | 33,384 → 136 kB | 33,296 → 31,783 kB | 144 / 33,365 kB, idle 12 s → **137 / 66 kB, 0.7 s** |

**Other screens, unchanged at every size:**
- Bookings with 300 past bookings: 1 request, 54 kB.
- Games with 60 open games: 34 kB.
- The 30-player game: 8 requests, 18 kB.
- Activity with 500 notices: 68 kB.
- Messages and Profile: under 1 kB.
- Duplicate requests: none on any screen.
- After unmount, no screen leaves an interval running or a Realtime channel open.

**Realistic navigation** (the app's own QueryClient): Courts → a club → back to Courts → the same club again.
- Returning to Courts costs 0 requests up to 100 clubs. At 500 clubs it costs 2 refreshes, and redrawing 15,000 stand-in rows takes about 7 s; a phone's FlatList draws only the visible rows.
- Reopening the same club costs 1 request (its quote).
- Account switches: 1 request for a new account, 0 when returning to a cached one (the cache is keyed per account).

**Fixed today:**
1. **Home** read every club's slots for the day just to count clubs. It now reads `club_discovery`: one row per club, at most 100.
2. **Club page on an older server.** The first version of the p_club fallback read every club's slots while the club's name was unread (33 MB at 500 clubs). Caught by this matrix and fixed: the page waits for the name.

**Still open: the Courts list.**
- It reads every club's day: 6.5 MB at 100 clubs, 32 MB and about 15 s at 500.
- This needs Main's summary contract (posted on #314, item 3).
- It is acceptable for the pilot: 0.2–0.8 MB for 1–10 clubs.

**Not measured here:**
- memory on a phone;
- JS frame times;
- picker latency on the iPhone 11.

These belong in the device suite.
