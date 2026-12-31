# 0.9.0 performance and resilience (Aux, 13 Dec, WS14)

Measured on the local test database through the app's real screens (jest renderer, `e2e/perf/run.sh`), 500 synthetic clubs.
These are **relative** numbers on a shared 2-core container, not phone timings. Results:
`mobile/e2e/perf/results/2026-12-13-ovn-090s8-500*.json`.

| Screen | Requests | kB | Duplicates | Usable (ms) | Usable with +400 ms per request |
|---|---|---|---|---|---|
| Home | 7 | 136 | 0 | 1799 | 919 |
| Courts (500 clubs) | 11 | 319 | 0 | 2185 | 5039 |
| Club page | 10 | 47 | 0 | 424 | 1678 |
| Bookings (300 past) | 2 | 54 | 0 | 290 | 554 |
| Games (60 open) | 5 | 34 | 0 | 1888 | 1367 |
| 30-player game | 8 | 18 | 0 | 341 | 706 |
| 30-player chat | 7 | 1 | 0 | 344 | 1126 |
| Activity | 2 | 68 | 0 | 314 | 795 |
| Notifications (500) | 0 | 0 | 0 | 50 | 40 |
| Messages | 2 | 0 | 0 | 325 | 664 |
| Profile | 8 | 0 | 0 | 472 | 1202 |
| Navigation, account switches | — | — | 0 | — | — |

Findings:
- **No duplicate requests anywhere**, and the **same request counts under latency**: no retry storms and no polling storm.
  Nothing keeps running after a screen closes (0 intervals and 0 realtime channels after unmount).
- **The 0.9.0 backend adds no cost.** On this machine, Courts at 500 clubs takes about 2.4 s to idle at 0.9.0
  (3 runs: 2426–2602 ms), 2443 ms at 0135 (0.8.0 staging), and 2637 ms at the 7 Dec stage 080c5. The slowest request is
  about 335 ms at all three. The 7 Dec file (1248 ms) came from a different machine. Same requests (11) and data (319 kB).
- One more interval on Courts than on 7 Dec: `useToday`'s one-minute date check (the 12 Dec rollover fix). Intended;
  stopped on unmount.
- Large customer lists and desk search: database `perf_scale` suite PASS (p8 matrix). Long chat: `messaging-long` journey
  PASS. Notification burst: 500 notifications render with 0 requests from the list.
- WS6's minute tick adds one re-render per minute on five screens while they are open. No requests.

**Not measurable here (device rows):** cold start on the phones, repeated foreground/background, low memory, real radio
conditions. Device sitting 8 records cold start (stopwatch, three runs), 20 background/foreground switches on Courts and the
calendar (no duplicate booking or stale day), and a 15-minute map session (MAP-20). No speculative optimisation was made.
