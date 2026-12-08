# P-801: push token possession proof (Aux, 8 Dec) — proposal for Main, measured locally

**Status:** proposal. Nothing sent, nothing activated, push stays disabled. The SQL is `mobile/e2e/db/proposals/push-token-proof.proposal.sql`, applied only to the disposable local database (stage `080i9pp` = Main's #362 `2bfd7390` + the proposal). It is not a migration; Main owns the real one.

## The problem (measured on #362, stage 080i9)

`register_push_device` pauses another account's live row as soon as anyone registers the same Expo token (`token_moved`). Whoever holds the victim's token string can repeat this. Harness WS7: an attacker claiming every 10 min for 24 h leaves the victim reachable **35 of 1,440 min (2.4 %)**, and the attacker's own generic alerts reach the victim's phone. Both suppression and cross-account delivery come from the same step: moving the token on a claim that proves nothing.

## The design

A token moves to another account only after the claiming installation proves it **receives** pushes for that token.

1. A claim of a token live under another account binds the claimant's row as usual, but holds it disabled (`pending_token_proof`). The other account is not paused and its queue is not dropped. The answer carries `proof: "pending"`.
2. One silent push `{v:1, t:"v", n:<64-hex nonce>, p:<claimant>}` (no title, no body, TTL 10 min) is queued to the token in a separate table (`push_token_proofs`), taken by the sender with `claim_push_proofs()`. `claim_push_work` is unchanged.
3. The phone that holds the token receives it. The app answers `confirm_push_token(installation, device_secret, nonce)` only if `p` is the signed-in account. Only then are other accounts' rows paused and their queues dropped.
4. A proof lasts 10 minutes. At most 3 proofs per token per hour (a separate log, so re-creating installations cannot reset it); further claims answer `proof: "limited"` and send nothing.
5. A held claim whose conflict has gone (no other account's live row with that token, e.g. `DeviceNotRegistered`) is enabled at its next registration.

## Lifecycle, with evidence (stage 080i9pp, harness 42/42 PASS; app unit tests `pushTokenProof.test.ts` 10/10)

| Case | Behaviour | Evidence |
|---|---|---|
| Issuance | Bind returns a 64-hex device secret (unchanged); a conflicting claim also returns `proof` | harness first-bind, P1 |
| Secure storage | Secret in SecureStore; the nonce is never stored or logged | `pushTokenProof`: nothing stored |
| Token refresh (FCM/APNs) | Same installation, new token, no conflict: stays live | P6 |
| Account switch / logout | Forget with the newest secret (unchanged); a proof answers only with the current secret, never a pending forget's; nothing for a past owner | `pushTokenProof` (no secret, past owner, switch mid-answer) |
| Reinstall, same person | Same-account rows with the token removed (unchanged) | 0124 rule, unchanged |
| Device handed to another person | New owner held, proof arrives on their phone, confirmed, old owner paused, old queue dropped | P1 |
| Credential loss | No secret on the phone: `p_rotate` rebind (unchanged); proof not answered until a secret exists | `pushTokenProof` |
| Deletion | Device row deleted → its proofs deleted (cascade); `push_forget_closing` unchanged | P6 |
| Hostile replay | The proof goes to the victim's phone, which ignores it (names another account); the attacker's guessed, foreign or expired answers are `stale`; victim live | P2, WS6 (5 claims) |
| Repeated conflicting claims | Victim reachable **1,440 of 1,440 min** under the WS7 day; at most 3 silent, empty pushes an hour reach the victim | WS7 (proof), P3 |
| Concurrent registration and dispatch | Claim vs proof answer vs owner heartbeat vs sender: at most one live row; an advisory lock per token serialises claims | P4, WS7 race |
| Dispatch while held | Nothing of the claimant's reaches the token (`device_disabled`); a withdrawn claim leaves no proof to send | P5 |

## App side (prepared, not active)

- `lib/push/payload.ts` `parseProofPush`: the exact shape only. `parsePush` returns null for it, so it is never shown, counted, cleared or routed.
- `lib/push/device.ts` `confirmToken`: in the device queue; current secret only; nothing for a past owner or a malformed nonce; errors (including a missing function) report nothing and are not retried.
- `lib/push/PushRoot.tsx` `onProof` on the received listener. The `confirm` RPC is **not wired**: the stage-compatibility gate refuses a call to a function no stage has. Wiring it is one line once Main ships `confirm_push_token`.

## Limits (for device acceptance and Main)

- The proof is answered while the app is in front. Registration happens at launch and foreground, so the push normally arrives within seconds while the app is open. A closed or backgrounded app answers at its next launch, when a new claim issues a new proof (within the hourly limit).
- iOS: a silent push (`content-available`) reaching the received listener in the foreground must be confirmed on the iPhone 11. Android data-only: the Galaxy A17. Neither is claimed here.
- The nonce is plain text in a server-only table (RLS on, no policy), so the sender can send it. Its hash is on the device row.
- Main to decide: the hourly limit (3), the proof lifetime (10 min), and log retention (a day is enough).
