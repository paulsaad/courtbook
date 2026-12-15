# Push sender monitoring — final package (WS11, Main, 14 Dec)

**Nothing configured.** No check, account change, variable or schedule. Push stays off in 0.9.0. Supersedes the
alternatives section of `day15/PUSH-MONITORING-RECOMMENDATION-090.md` (same recommendation, now with the full detection
matrix, the disablement rule and the monitor's own failure).

## Recommendation

One Healthchecks.io check `matchslot-push-sender` in the existing account (the auth-mail monitor's): period **1 min**
(the send route runs every minute, #468, Vercel Pro cron), grace **5 min**, e-mail to Paul, option **"Ignore the ping,
stay in the paused state"** (sticky pause) on. The route pings a server-only address `HEALTHCHECKS_PUSH_URL` **after**
its run, with a 3 s timeout; a ping error never blocks or retries a send and is reported to Sentry as an error event.

| Route outcome (push activated) | Ping |
|---|---|
| Ran, every step ok, no message failed, oldest waiting message < 10 min (including "nothing to send") | success |
| A step failed (database, provider, credentials) | `/fail` "step <name> failed" |
| Some messages failed, others sent | `/fail` "sent 37, failed 3" (counts only) |
| Oldest waiting message ≥ 10 min | `/fail` "queue age 14 min, 37 waiting" |
| `PUSH_ENABLED` ≠ 1 while the address is configured | `/fail` "disabled" |

No ping carries a device token, a message, a name or an identifier.

## Detection matrix

| Situation | What arrives | Result | Delay |
|---|---|---|---|
| Sender stops (cron removed, deployment broken, project paused) | nothing | down → e-mail | ≤ 6 min |
| Stops **while the queue is empty** | nothing (a healthy empty run still pings success) | down → e-mail | ≤ 6 min |
| A run fails | `/fail` | down → e-mail at once | ~1 min |
| Partial failure | `/fail` with counts | down → e-mail at once | ~1 min |
| Stuck queue (runs say ok, messages wait) | `/fail` queue age | down → e-mail | ≤ 11 min |
| Push switched off **by mistake** | `/fail` "disabled" | down → e-mail | ~1 min |
| Push switched off **on purpose** | Paul first pauses the check (sticky); "disabled" pings are ignored | no alarm | — |
| Re-enabled | Paul resumes the check; the next success ping sets it up | — | — |
| Ping cannot leave Vercel (network, DNS, Healthchecks ping endpoint down) | nothing reaches the check | down → e-mail (if Healthchecks' alerting is up); Sentry error from the route | ≤ 6 min |
| `HEALTHCHECKS_PUSH_URL` missing after activation | no ping | down → e-mail; `/api/health` reports "push monitor not configured" | ≤ 6 min |
| **Healthchecks.io itself fully down** | — | **not detected by this check** (accepted; Sentry uptime on `/api/health` still independent) | — |
| E-mail not delivered | — | not detected; optional second free channel (for example Telegram) on the same check | — |

Before activation the check is not created, so nothing can raise a false alarm while push is deliberately off.

## Limits and cost (checked 14 Dec, healthchecks.io pricing page)

Hobbyist plan **$0/month**: 20 checks (2 used with this one), **100 log entries per check** (at one ping a minute,
about 100 minutes of history: enough for alerting, not an audit log; the route's own run log stays the record), e-mail
alerts included. SMS/WhatsApp are paid credits and not needed. Vercel cron every minute needs the Pro plan (verified
13 Dec for #468). No other cost.

## Owner setup at push activation (about 5 minutes; not now)

1. Healthchecks.io → existing project → Add check `matchslot-push-sender`, period 1 minute, grace 5 minutes; Filtering
   rules → "Ignore the ping, stay in the paused state".
2. Copy its ping address into the staging (then live) Vercel project as server-only `HEALTHCHECKS_PUSH_URL`.
3. Watch for the first green ping; send one test e-mail from the check page.

## Code status

Not written. Today's c10 (#471) uses Sentry cron check-ins (one free slot, already used by `deletion-retry`). The
change replaces those two calls with the pings above, on a separate branch, after Paul's decision D3.

## Classification

**Deferred to push activation** (not a 0.9.0 freeze, staging or production blocker: push is off and the route is inert
unless `PUSH_ENABLED=1` with both credentials). It **blocks push activation**.
