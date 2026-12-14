# P-801: push token possession — app side on Main's 0135, and two findings (Aux, 8 Dec)

Main's **0135** (#365 `88757176`) implements possession proof. The overnight Aux proposal is superseded and removed; the measured idea is the same. Push stays OFF: nothing was sent, activated or configured.

## App contract implemented (0135)
- `register_push_device` may answer `proof: "pending" | "limited"` (`parseRegisterAnswer`; any other value is refused).
- A data-only challenge `{v:1, t:"v", i:<claiming installation>, n:<64-hex nonce>}`. `parseProofPush` reads it. `parsePush` returns null for it, so it is never shown, counted, cleared or routed.
- The app answers only a challenge whose `i` is **its own installation**, for the signed-in account, with its **current** secret (never a pending forget's): `confirm_push_token(i, secret, n)`. Answers: `proven | not_pending | expired | mismatch` (`parseConfirmAnswer`). Nothing is sent for a past owner, another installation, a malformed nonce, or without a stored secret. Nothing is stored, logged or retried.
- Wired in `lib/push/PushRoot.tsx` (received listener → `onProof`). The stage-compatibility check passes at 0135.

## Evidence: stage `080j` = #365 migrations 0123–0135 unmodified; harness uses the app's own parsers and rule
| Check | Result |
|---|---|
| WS6: B claims A's token 5x: A never paused, queue kept, B unproven, one live row | PASS |
| WS7 day: attacker claims every 10 min for 24 h | **PASS: A reachable 1,440 of 1,440 min** (was 35 = 2.4 % on #362) |
| P1 handover: data-only challenge, C's app answers, then A paused and A's queue dropped | PASS |
| P2 hostile replay: A's phone ignores a challenge naming B; guessed or foreign answers `mismatch`, expired `expired` | PASS |
| P3a repeated claims from one installation: one challenge | PASS |
| **P3b** 8 claims from fresh installations in an hour | **FAIL: 8 challenges reach the owner's phone** (limit is 3 per token, 5 per account) |
| P4 concurrent answer, heartbeat, claim and dispatch | **FAIL: two live rows** (cause = P4b) |
| **P4b** C proves the token, then a heartbeat of A's installation with the same token | **FAIL: A live again beside C** |
| P5 nothing of an unproven claimant is sent (`unproven`); a withdrawn claim leaves no challenge | PASS |
| P6 token refresh stays proven; a claim outliving its holder proves itself; deletion cascades | PASS |

## Findings for Main (0135)
- **F-801-A (low): the hourly challenge limits can be evaded.** Each claim runs `delete from push_devices where token = p_token and installation <> p_installation and profile_id = me`. That cascades to `push_token_challenges`, which is where the 3-per-token and 5-per-account counts are taken. An account that claims from a new installation id each time (ids are chosen by the client) restarts both counts. Measured: 8 silent, content-free challenges in an hour reached the owner's phone. **Fix:** count from a log without a foreign key, or keep the challenge rows (`on delete set null`).
- **F-801-B (low–medium): a proven handover can be undone by the old owner's heartbeat.** 0131's heartbeat re-enables a `token_moved` row with no proof. After C has proved the token, a heartbeat of A's installation with that token (a delayed request, or a previous owner who kept their installation's secret and session) makes A live again beside C. The result is two accounts on one token, and A's (generic) alerts and badge reach C's phone. That is the cross-account delivery P-801 was meant to close. **Fix:** treat re-enabling a `token_moved` row whose token is now held, proven and live by another account as a contested claim (unproven plus a challenge), not as a heartbeat.

Neither finding blocks shipping with push OFF. Both should be fixed before push is activated.

## Limits
- The challenge is answered while the app is in front (registration happens at launch and foreground). Background answering is not claimed.
- iOS silent push in the foreground (iPhone 11) and Android data-only (Galaxy A17) are device-acceptance items. Neither is claimed here.
