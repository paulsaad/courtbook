# Campaign C9 — network cost over time, background behaviour, leaks (16 Dec)

**What runs.** `mobile/__tests__/networkBudget.test.tsx` renders the real screens and hooks, with the network answering at once and Jest's clock. The main screens are Home, Courts, Games, Bookings, Messages, Activity, Chat, Game, Desk Overview and Desk Calendar. Each is observed for:
- 10 minutes in the foreground;
- 10 minutes in the background;
- the return to the foreground;
- 10 minutes after the screen is closed.

Results are in `C9-network.json`.

**Results**
| Screen | Calls on open | Foreground, 10 min | Background, 10 min | Back in front | After close, 10 min |
|---|---|---|---|---|---|
| Home | 7 | 35 | **0** | 8 | **0** |
| Courts | 3 | 0 | **0** | 3 | **0** |
| Games | 5 | 0 | **0** | 4 | **0** |
| Bookings | 2 | 10 | **0** | 2 | **0** |
| Messages | 2 | 55 | **0** | 3 | **0** |
| Activity | 2 | 10 | **0** | 2 | **0** |
| Chat | 4 | 35 | **0** | 5 | **0** |
| Game | 5 | 10 | **0** | 5 | **0** |
| Desk overview | 10 | 50 | **0** | 10 | **0** |
| Desk calendar | 8 | 230 | **0** | 9 | **0** |

- **Background and after closing:** no screen makes any call. There is no leaked poller or timer.
- **Desk calendar:** 200 of its 230 calls are `desk_day_version`, a tiny "has anything changed?" check every 3 s, as designed. Full reads happen only on a change, or every 60 s (10 each).
- **F-C9-1 (low; recorded, not changed tonight).**
  - *What happens:* the unread counts (`unread_notice_counts`) are designed as one 30-second poll, which would be 20 calls in 10 minutes. On Home, Messages and Chat they run at about 35 per 10 minutes.
  - *Why:* each screen has two observers of the same query (for example the Bell and the Messages badge). React Query runs one interval timer per observer, and only concurrent fetches are merged.
  - *Cost:* about one extra tiny request per 30 seconds while those screens are in front.
  - *Fix (a later release):* exactly one observer drives the interval.
- **Profile:** reads `profiles` twice on open (the name, then the details). Two small reads; recorded.

**Not measured here:** memory and render counts on the device. Jest has no native memory model. The leak check above covers timers and pollers, which is the usual React Native leak.
