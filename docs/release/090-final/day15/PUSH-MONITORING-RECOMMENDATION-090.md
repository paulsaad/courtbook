# Push sender monitoring at zero cost: recommendation (WS26, Main, 15 Dec)

**Nothing was created or configured.** No monitor, no account change, no secret, no purchase. Push stays disabled.

## What must be detected (Paul, 15 Dec)

| # | Situation | Why it matters |
|---|---|---|
| M1 | A run fails | Messages are not sent |
| M2 | A run partly fails (some messages fail) | Some players miss messages |
| M3 | The queue is stuck (messages wait for a long time but runs say "ok") | A run that finds nothing it can send still looks healthy |
| M4 | The sender stopped entirely (no runs at all), even with nothing queued | The schedule, deployment or project is broken |
| M5 | Push was switched off on purpose | The off switch must never be silent |

A health check inside the same application is not enough alone: if the application is down, it cannot report that it is down.

## What exists today

| Piece | Independent of the app? | Covers | Gap |
|---|---|---|---|
| `/api/health` polled by Sentry uptime (alert A4) | Yes (Sentry polls from outside) | Website down | Says nothing about the push sender (M1–M5) |
| c10 (#471): Sentry **cron** check-ins from the send route (`src/lib/push/monitor.ts`) | Yes: Sentry raises a *missed* check-in on its own | M1, M2 (error when any step fails), M4 | (a) The Sentry Developer plan allows **one** cron monitor and `deletion-retry` uses it (verified 30 Nov); a second needs the Team plan plus pay-as-you-go: **not zero cost**. (b) While push is off nothing is sent, so **M5 is silent**. (c) A run that sends nothing because everything is waiting reports "ok": **M3 is not detected** |
| Healthchecks.io (already used for the auth-mail monitor, L20) | Yes (separate company and infrastructure) | Any job that pings it | Not yet connected to the push sender |

## Alternatives compared

| Option | Cost | M1 | M2 | M3 | M4 | M5 | Notes |
|---|---|---|---|---|---|---|---|
| A. Sentry cron (c10 as built) | Team plan + pay-as-you-go | yes | yes | no | yes | no | Paid; second monitor not available on the current plan |
| B. Move `deletion-retry` off Sentry, give its slot to push | $0 | yes | yes | no | yes | no | Moves the problem to the deletion worker |
| **C. Healthchecks.io check for the push sender** | **$0** (Hobbyist: 20 checks, free, no card) | yes | yes | yes (with the queue-age rule below) | yes | yes (with the "disabled" ping below) | Same pattern as L20; independent of Vercel, Supabase and Sentry |
| D. A GitHub Actions schedule that reads the queue | $0 | partly | partly | yes | partly | no | Scheduled workflows can be delayed or switched off by GitHub after inactivity; another moving part that can itself stop |

## Recommendation: C, Healthchecks.io

One check named `matchslot-push-sender`, period 1 minute, grace 5 minutes, e-mail alert to Paul (the free plan's e-mail alerts are enough).

What the send route would do (a small code change on a separate branch, after Paul says yes; it replaces the two Sentry check-in calls of c10 with pings, same places):

| Case | Ping | Detected as |
|---|---|---|
| Run finished, no step failed, oldest waiting message younger than 10 minutes | `…/<uuid>` (success) | healthy |
| A step failed, or some messages failed (M1, M2) | `…/<uuid>/fail` with a one-line reason (counts only, no tokens, no text) | down, e-mail |
| Oldest waiting message older than 10 minutes (M3) | `…/<uuid>/fail` "queue age 14 min, 37 waiting" | down, e-mail |
| No runs at all (M4) | nothing arrives | down after 1 + 5 minutes, e-mail |
| Push switched off (`PUSH_ENABLED` not 1) after activation (M5) | `…/<uuid>/fail` "disabled" | down, e-mail; if intended, Paul pauses the check (it resumes on the next ping) |

The ping URL is a secret-like address held as a server-only environment variable (`HEALTHCHECKS_PUSH_URL`); a missing variable means "do not ping" and is itself reported in `/api/health` as "push monitor not configured" once push is enabled. The ping never carries a device token, a message text or a person's identity.

Before activation the check is simply not created, so nothing can raise a false alarm while push is deliberately off.

**What Paul would do at activation (not now):** create the check in the existing Healthchecks.io account (the one used for L20), copy its ping address into the Vercel project's server-only variable, and confirm one test e-mail. About 5 minutes.

## What is not claimed

- No real-time guarantee: detection takes up to about 6 minutes (period + grace).
- Healthchecks.io's free plan is a vendor offer that can change; if it does, option B is the fallback at $0.
- Delivery to the phone (Apple/Google) is outside what any of these options can see; the sender's receipts are what the run counts as failures.
