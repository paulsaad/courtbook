# Push token claims: residual risk of #352's rule, and a safer design (WS8, 8 Dec)

Status: review and design. **Nothing is activated.** Push stays off:
- no Expo access token is created;
- no Vault secret is set;
- no worker is scheduled.

Firebase is configured as Paul and ChatGPT verified it (`matchslot-staging` and `matchslot-production`, Spark plan, both Android apps registered, staging FCM and APNs credentials associated). None of it needs recreating.

## 1. The rule today (0124, with #352's token rule folded in)

When account B registers an Expo token that account A's installation already holds:
- A's installation is not deleted and not rebound.
- A's installation is disabled (`token_moved`), and its queued pushes are dropped.
- B's installation is bound to the token.
- A's next heartbeat re-enables A (same session or secret) and disables B in turn.

Tests: `supabase/tests/push/push.sh` R12–R12h.

## 2. Residual risk (finding P-801, medium; needs A's Expo token)

**A token is not proof of identity.** An attacker who has learned A's Expo push token can register it from account B, on any installation:

1. **Suppression.** A's pushes stop until A's next heartbeat (app open). Re-registering in a loop keeps A paused most of the time. R12f proves the binding is never *removed*; it does not prevent the *pause*.
2. **Injection.** B's installation now holds A's token, so **B's own notifications are delivered to A's phone**. B controls part of their text: chat messages that a second account of B sends to B. MatchSlot's name on arbitrary text is a phishing channel.

How an Expo token could leak: device logs, a support screenshot, a server log. It is never shown in the app. The likelihood is low; the impact is real once push is active.

## 3. Safer design: prove possession by receiving a push

A push token only means something on the phone that *receives* it. So a contested claim is proved by delivery:

1. Account B registers a token that **another account's** live installation holds:
   - the claim is stored as **pending** (`push_token_claims`: installation, account, token, a nonce hash, expiry 10 minutes);
   - A is **not** paused;
   - B is **not** bound.
2. The worker sends a **data-only** challenge to the token. It carries the claiming installation id and the nonce, and has no visible content.
3. The app that receives it answers `confirm_push_token(installation, nonce)`, but only if the installation id in the challenge is **its own**.
   - Legitimate reinstall: B's own app answers within seconds. A is then disabled (`token_moved`) and B is bound.
   - Attack: A's phone receives the challenge for B's installation id, sees it is not its own, and ignores it. The claim expires, and A is never touched.
4. Claims are rate-limited per account and per token (for example 3 an hour). Expired and failed claims are counted for `push_health`.
5. Same-account reinstall (R12): unchanged; the old installation of the same account is replaced at once.

| Case | Today | With proof |
|---|---|---|
| Stolen token, attacker registers | A paused; B's pushes reach A's phone | Nothing changes for A; the claim expires |
| Phone reinstalled, another account signs in | A disabled at once; B bound | A disabled seconds later (after the answer); B bound |
| Same account reinstalls | Old installation replaced | Unchanged |
| The app cannot answer (offline) | — | The claim expires; the next app start claims again |

**Cost:**
- a table and two functions (`register_push_device` returning `pending_proof`, and `confirm_push_token`);
- a worker task that sends the challenge;
- an app handler (Aux);
- tests R13a–R13h (one per row above, plus rate limit, expiry, a replayed nonce, and a wrong installation).

It is not implemented here. It belongs to push activation (0.8.x), with Aux. **Decision P1 for Paul:** adopt it before activation (recommended), or accept P-801 for the pilot.

## 4. Test coverage against WS8's list

| WS8 case | Where | Status |
|---|---|---|
| two accounts claiming one token | push.sh R12b–R12f | covered (the pause residual above) |
| rapid conflicting registration | R12f (repeated claims) | covered for "never removed"; suppression is §2 |
| token rotation | R12g | covered |
| logout and account switch | push.sh (forget_push_device with secret; installation-bound take-over) | covered |
| reinstall | R12 (same account), R12h (another account) | covered |
| deleted account | `push_account_closing`, deletion suites | covered (registration refused while closing) |
| delayed registration | heartbeat path | covered (last_seen, 30-day staleness) |
| invalid-token receipts | `device_not_registered` path | covered |
| worker retry, duplicate delivery | push outbox claims | covered in push.sh (outbox) |
| staging/live mismatch | app build profile (Aux) | app-side; not a database rule |
| preference changes | `set_push_preferences` drops queued pushes | covered |
| booking and chat privacy | push payload carries no message text (0102 rule) | covered by chat_privacy and push.sh |
| malicious deep-link payloads | app (Aux) | app-side: the app must accept only its own routes |
| push failure never aborts booking, cancellation, payment or refund | outbox written in the same transaction; delivery is separate | covered (confirmations suites, sim) |

## 5. Activation checklist (when authorized, not now)

1. P1 decided (proof of possession, or accept P-801).
2. An Expo access token created by Paul. It is stored only as a Supabase Vault secret (staging first), read by the worker through a definer function, and never in the repository, Vercel or the app.
3. Staging Firebase credentials are already associated. The production association is pending.
4. The push worker scheduled on staging with `push_health` alerting, then a device acceptance on the Galaxy A17 and iPhone 11.
5. Live: the same after staging acceptance, with production credentials.
