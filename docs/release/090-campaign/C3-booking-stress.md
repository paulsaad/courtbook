# Campaign C3 — booking concurrency against a real local database (16 Dec)

**What runs.**
- `mobile/__tests__/localdbBooking.test.ts` runs the app's real code against the database:
  - player path: `fetchQuote` → `reserve` (with its retries) → `findByToken` reconciliation;
  - desk path: the real `serverSource` → `walkIn` / `checkRequest` / `withdraw`.
- **Database:** a scratch copy of this tree's schema (0001–0149, `ae0d9b04`) plus the club090 fixture.
- **Connection:** through the PostgREST stand-in (`__tests__/fixtures/localdb/pgrest.ts`).
- **Calls per round:** concurrent, 12 at a time.
- **Network faults, per call, by round:** 0%, 10% or 25%. Half are dropped *before* the database, half *after commit* (the answer is lost).

**Scale (`C3-booking-summary.json`).**
- 200 seeds × 8 rounds = 1,600 rounds, about 133,000 database calls.
- Faults injected: 4,414 calls dropped before the database and 4,477 answers lost after commit.
- Player operations: 41,801 reservations, 10,422 double taps, 4,909 cancellation races with an immediate re-book by another player, and 4,900 re-books of freed slots.
- Desk operations: 18,837 walk-ins, 1,891 replays with the same request id, and 498 "discard" calls after a lost answer.

**Invariants, checked against the database after every round.**
| Id | Rule | Violations |
|---|---|---|
| I1 | No two active bookings overlap on one court | 0 |
| I2 | At most one booking per reservation token | 0 |
| I3 | "reserved" means the booking exists, belongs to that player, and has the requested court, times and quoted price | 0 |
| I4 | "refused" means no booking exists | 0 |
| I5 | "uncertain" is resolved correctly by the app's token lookup | 0 |
| I6 | A double tap never makes two bookings | 0 |
| I7 | A cancelled booking frees its slot | 0 |
| I8 | No app booking lies inside a court closure | 0 |
| D1–D4 | Walk-ins: booked, refused, withdrawn, uncertain-then-checked, and replay with the same id gives the same booking | 0 |

**Defects found in the test harness while building this (fixed, not app defects).**
- Tokens were undefined because `expo-crypto` has no Jest implementation. The suite now mocks it with a real UUID and asserts the token is one.
- I7 false alarm: two cancelled bookings in one slot. The freed slot is now re-checked at re-book time.

**F-C3-1 (server, informational; the app is not exposed).**
- *What happens:* two in-flight `reserve_quoted` calls with the *same token* at the same moment. One books; the other gets `slot_taken` instead of returning the same booking. Seen 45 times in 10,422 probes. It never produced two bookings, and the booking was always named by the other tap.
- *Why the app is not exposed:*
  - It never sends one token twice at once: `PendingReservation` stays busy until the first answer (existing test "blocked while the first request is still in flight").
  - A retry after a lost answer is sequential and is treated as possibly committed, so it ends "uncertain", followed by a token lookup.
- *Optional for Main:* lock the token, as `staff_book_req` already does. Not needed for 0.9.0.

**Replay.** Seeds fix which operations are generated. The interleaving of concurrent calls is the scheduler's, so a failure is reproduced by re-running its seed a few times (as with F-C3-1 above).
