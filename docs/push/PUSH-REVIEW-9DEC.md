# Push review, 9 Dec (WS13–WS16): lifecycle, lock-screen privacy, worker reliability, staging/live isolation

Status: review and tests only. Push is **not activated**: no token, no schedule, no Expo access token, `PUSH_ENABLED` unset.
Nothing here changes an external service.

## WS13. Lifecycle and concurrency (contract for Aux)

The contract is in:
- `docs/push/PUSH-TOKEN-CLAIMS-8DEC.md` (registration, forget, takeover);
- `docs/push/PUSH-POSSESSION-0135.md` (P-801: a contested token is proved by receiving a data-only challenge).

| Event | Server answer | App must |
|---|---|---|
| First registration, own token | `{badge, g, device_secret}` | Store the secret in secure storage |
| Same account, same session | Heartbeat: no secret, newer `g` | Keep the stored secret |
| Same account, new auth session | Bind with a new secret | Replace the secret |
| Token held live by another account | `proof: pending` (or `limited`) | Wait for the `t:'v'` challenge; call `confirm_push_token(installation, secret, nonce)`; never show it |
| Sign-out | `forget(installation, secret)` | Send even if offline later; a late forget never unbinds a newer owner (R10) |
| Reinstall, same account | Old installation replaced | Nothing |
| Account closing | Devices and queued pushes removed at once; registering is refused (D1, D2) | Show nothing |

Tests: push.sh R1–R14f, D1–D2 (concurrent registrations R13; two senders Q1; two runs Q11).

## WS14. Lock-screen privacy matrix

What can appear on a lock screen is fixed in the database (`push_text`), not composed by the sender or the app.

| Source | Pushed? | Lock-screen title / text | Payload |
|---|---|---|---|
| Booking confirmed, changed, cancelled, moved, unlinked; court resolved or lost | Yes (category `bookings` or `games`) | "MatchSlot" / "You have a booking update." or "You have a game update." | `v,t,id,r,k,b,p,g` |
| Join request, accepted, declined; player joined, left, removed; game cancelled or full | Yes (`games`) | "MatchSlot" / "You have a game update." | as above, `m` instead of `b` |
| Chat message | Yes (`messages`) | "MatchSlot" / "You have a new message." or "You have new messages." | conversation id, sequence |
| The player's **own** booking confirmation | No (in-app only, N1) | — | — |
| Photos, refunds, payments, credits, staff, account, walk-in, desk, any future kind | **No**: no category, never queued (L2, L3) | — | — |
| Badge sync | Silent | No text, TTL 0 (B5) | count and clear list |
| Possession challenge (0135) | Silent, data-only | No text | `v,t,i,n` |

**Never on a lock screen:**
- a person's name or the club;
- the court, time or amount;
- a message's text.

A notice whose own text names all of these still produces only the fixed words, and none of it reaches the payload (L4, L4b).

**Payload values** are UUIDs, integers and the kind only (L5). `p` (the profile id) lets a phone signed in to
several accounts route the alert. It is pseudonymous; it passes through Expo and Apple/Google, never a screen.

**Residual.** Seeing "You have a booking update." reveals that the person uses MatchSlot and has some booking
activity. That is inherent to any alert. The per-category switches (bookings, games, messages) let a player turn it off.

Tests added in push.sh: L1, L1b, L2, L3, L4, L4b, L5. **121 of 121 pass locally.**

## WS15. Worker reliability

| Failure | Behaviour | Test |
|---|---|---|
| Two runs at once | The second answers `busy` and does nothing | Q11 |
| Two senders claim at once | Disjoint jobs (`SKIP LOCKED`) | Q1 |
| Sender dies after claiming (lost answer) | Job held 2 min, then claimed again | Q2, Q3 |
| Expo transient refusal | Backoff 1/5/15/60 min, at most 5 attempts, then `failed` | Q4, Q5 |
| Expo permanent refusal | `failed` at once, never retried; `DeviceNotRegistered` disables the device | Q6, Q10 |
| One failing job | Never blocks the others | Q8 |
| Authorisation changed between queueing and sending | Re-checked at claim: read, newer revision, deleted, blocked, hidden, not a member, preference off, session gone, closing, suspended | N5–N13, H5–H8 |
| Old work | Jobs older than 24 h expire unsent; notices older than 24 h are never queued | N9, N9b |
| Slow database | `push_sender`: statement_timeout 10 s, lock_timeout 1 s, idle-in-transaction 15 s; a booking never waits on push | T1–T3, F1, F8 |
| Sender reach | Only the sender functions; no table; no booking, payment or refund function | S1–S4 |
| Run budget | 40 s inside Vercel's 60 s; at most 5 batches of 100 | `sender.test.ts` |

**Open at activation (not code):**
- **W1, the schedule.** The route expects a once-a-minute call (`CRON_SECRET`), not yet in `vercel.json`.
  - Vercel's cron frequency depends on the plan: the Hobby plan does not allow once a minute. Verify the plan at activation.
  - Alternatives: Supabase `pg_cron` with `pg_net` calling the route, or an external scheduler.
  - A decision for Paul at activation. Nothing changed now.
- **W2, monitoring.** `push_health()` reports:
  - jobs unsent after 2 min;
  - failures and disabled devices in 24 h;
  - receipts unchecked after 1 h;
  - audit rows past 31 days.

  An alert on these is part of activation (`docs/notifications/PUSH-SENDER.md`).

## WS16. Staging / live isolation

Separated:
- Each environment has its own database.
- So each has its own `push_devices`, outbox, secrets and sender credential.
- A staging sender reads only staging rows. There is no environment column, so there is no shared table to filter (W5).

**Residual R-16: one Expo project for both environments.** Expo push tokens belong to the Expo project. With one project and one access token:
- If a production token reached a staging database (only by someone with staging owner access inserting it, since
  registration needs a signed-in staging account and, if contested, proof of possession), a staging sender could send
  it an alert.
- The content would be one of the four fixed texts with staging ids: no personal data. On a tap, the app finds nothing
  in production.
- Impact is low, but a staging alert on a real phone is confusing.

| Option | Effect | Cost |
|---|---|---|
| A. Accept, with the sender **off** on staging except during a test window | Smallest change | A discipline rule |
| B. Separate Expo projects (staging build vs store build), each with its own access token and Expo's enhanced push security | A staging token cannot send to production tokens | New Expo project and credentials: **not authorized** ("Do not create a new Expo project") |
| C. An environment marker in the payload; the app drops foreign silent pushes | Covers silent pushes only: iOS displays alert pushes before the app runs | Small, partial |

Recommendation: **A now** (staging `PUSH_ENABLED` stays unset outside a test window), **B before the store build**.
Decision for Paul: **P-16**.
