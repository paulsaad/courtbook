# Campaign C4 — matchmaking and messaging simulation (16 Dec)

**What it is:** `mobile/__tests__/localdbGames.test.ts`.

**What it runs.** The app's own code, against the real database:
- `runGameAction`: join, leave, decide, remove and status;
- `postArgs`, which builds the post call;
- `sendMessage`, including Retry with the same message id;
- `deleteMessage`;
- `readChat`, both full and incremental reads (an incremental read is a reconnect).

**Database.** A scratch copy of the 0.9.0 schema plus the club090 fixture, with 80 fresh players.

**Network faults.** Per call, the round's rate is 0%, 10% or 25%. Half of the faults drop the call before it reaches the database; the other half lose the answer after the database has committed.

**Each round has two phases:**
- **Phase A:** players join and leave, racing on the same games. One player's own actions are sequential.
- **Phase B:** organisers decide, remove, close, reopen and cancel. At the same time, members and outsiders send messages, members delete their own, and readers reconnect.

**Scale** (`C4-games-summary.json`): 60 seeds × 6 rounds = 360 rounds, with 2,160 games, 39,066 game actions, 27,435 messages and 8,929 reconnect comparisons. **0 invariant violations.**

**Invariants**
- **G1:** the number of accepted players never exceeds `players_needed`.
- **G2:** the organiser is never one of the players.
- **G3:** an open game is never full, and a game closed as full is exactly full (a leave reopens it).
- **G4:** each player's row matches their own last answered action.
- **G5:** a lost answer is never assumed to have worked or failed. The app re-reads the game.
- **M1:** each message id is stored at most once, including after a retry.
- **M2:** a message reported "sent" is stored with its text; a non-member's message is refused and stored nowhere.
- **M3:** an incremental read from an older copy always equals a fresh full read (same messages, same order, deletions shown as deleted). A reader who has lost access gets "no access" from both reads.

**Controls (each mutation applied to a scratch copy only)**
| Mutation | Caught by |
|---|---|
| `join_match` no longer closes the game when it fills, and its capacity check is off by one | G1 and G3, at once |
| The chat write rule lets non-members post | M2, at once |
| The capacity check alone is off by one | Not caught, correctly: closing the game at full already refuses the extra join, and the game row lock serializes joins |

**Defect found in the test harness (fixed; not an app defect).** The app has one single-flight per phone, keyed on game and action. When 80 simulated players shared one copy of the module, one player's answer was handed to another. The harness now loads one copy per simulated phone.

**F-C4-1 (low; no change).** That single-flight key does not include the account. If one phone switched account while a join was still in flight, the second account's identical tap on the same game in that moment would receive the first account's answer. The screen re-reads the game after every action, so what is shown afterwards is the server's truth. Recorded only.

**Push notifications:** not touched. They stay off.
