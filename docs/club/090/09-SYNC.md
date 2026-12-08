# Real-time synchronisation strategy (B9, 8 Dec)

**Invariant:** the database is the only authority.
- The exclusion constraint on court × time, the price acceptance (0130), the payment state (0132) and the request ids (0128) decide every outcome.
- Real-time messages make screens fresher. They never decide, never carry the data a decision is based on, and are never required for correctness.

## 1. Today

| Surface | How it stays fresh | Evidence |
|---|---|---|
| Player website | read on load and after each action; the price is re-quoted at booking (0130) | web e2e, price suites |
| Player app | React Query refetch on focus and reconnect, one retry layer (Aux E4); Realtime on `notifications` only (0122) | Aux journeys, poor-network PN-1 |
| Reception website | every 60 s while visible, and on return to the tab (`DayCalendar.tsx` 280–305); after its own action, a targeted read (`landed.ts`) | DayCalendar tests |
| Native club mode | not built | — |
| Several receptionists | each desk polls; writes are serialised by the database; the loser gets a refusal code and re-reads | races, walk-in suite |

## 2. Proposal

1. **A desk change channel per club.**
   - A trigger on `bookings`, `blocks` and `courts` for club X sends `{club, day, kind}` through Realtime broadcast to `club:X:desk`.
   - The payload is a hint only: no ids, no names, no phones.
   - Subscribing requires a valid staff rank at club X (Realtime authorisation through RLS on `realtime.messages`, the same `club_can` check).
2. **Clients re-read on a hint**, debounced to 500 ms.
   - The 60 s poll stays, so a lost hint costs at most 60 s.
   - On reconnect: re-read at once.
3. **Players' availability.**
   - No push to every browsing player: that is too much fan-out, and the data is public anyway.
   - The player screen re-reads on focus and before showing the confirm step.
   - The booking call itself is authoritative and answers `slot_taken`, with the nearest free alternatives.
4. **Price changes while browsing.** The quote shown is binding only through price acceptance (0130). A changed price at booking returns `price_changed` with the new price, and the player confirms again. Nothing is charged at a price the player never saw.
5. **Stale caches.** Every cached view shows its age ("Updated 14:07"). A write never uses cached availability: it is a request, and the database answers.

## 3. Local test plan: scenarios, existing evidence, and what to add

| Scenario | Correctness (database) proven by | Freshness test to add |
|---|---|---|
| Player books while reception views the calendar | `staff_day__realistic_day.sh`, `races__booking_races.sh` (the desk save over it is refused `slot_taken`) | the hint reaches a subscribed desk session in < 3 s; without Realtime the next 60 s poll shows it |
| Reception creates a walk-in while a player browses | booking races; `availability__integration.sh` | the player's confirm step re-reads and offers alternatives |
| Reception moves a booking | `staff_moves__run.sh` (the move checks what the desk saw) | the other desk's sheet for that booking closes with "moved by another desk" |
| Player cancels | `m83__cancel.sh`, cancelled list | the hint, then the slot shows free |
| Club blocks a court | `blocks.sh` 108j (a desk booking inside a block is refused) | the player's next read hides the slot; a held checkout gets `slot_taken` |
| Price changes while a player is browsing | `price__price.sh` (+ controls) | — (already end to end) |
| Network interruption and reconnect | Aux PN suites (24 cases); website `loadFailed` state | the desk shows "not live" within 5 s of the socket dropping; one re-read on reconnect |
| Stale cached availability | price and availability suites (the server re-checks) | a 10-minute-old cached day cannot produce a booking without a fresh answer |
| Concurrent booking requests | `races__*` (12 race suites), `stress__booking_stress.sh` | — |

Scenarios 1–7 already prove correctness. Only freshness is new work, built with the channel, in its own suite (`supabase/tests/sync/desk_channel.sh` plus a web test). Realtime is not used for desks today, so nothing in 0.8.0 depends on it.
