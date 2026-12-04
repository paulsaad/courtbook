# Monitoring: exact proposed rules and a one-page operator view (4 Dec)

**Not applied.** Creating any rule is Paul's approval. Sentry project `courtbook-web` (Developer plan: email only, one member).

**Kept as they are** (applied 30 Nov):
- A1–A2;
- "Deletion worker missed/failed" (1535309, monitor `deletion-retry`);
- P2 "Deletion needs attention" (1555883).

**How the application reports**
- Only fixed messages (`SAFE_MESSAGES` in `src/lib/monitoring.ts`), with allowlisted tags (`area`, `code`, `status`).
- `scrubEvent` withholds any other message (`[withheld]`) and strips request bodies, cookies, headers, URLs' query strings and user data.
- `PRIVACY_PROBE` (a fake name, email, phone and code) is tested never to appear in an event (`monitoring.test.ts`).
- So no rule below can carry personal data, tokens, email codes, payment secrets or Apple credentials.

**Columns:**
- **Now** = the current application already emits the signal;
- **New** = needs instrumentation that does not exist yet.

**How each rule fires:** every rule below is an **issue alert**, filter "message equals", action **email Paul**. The *interval* is the minimum minutes between emails for the same issue. That is the main defence against alert fatigue, together with one rule per problem class and fixed messages that group into one issue each.

| # | Signal (exact message, or metric) | Env | Threshold / period | Severity | Email subject (Sentry) | Interval | Test | Response | Source |
|---|---|---|---|---|---|---|---|---|---|
| N1 | `auth: sign-in code could not be sent` (tags `code`, `status` ≥ 500) | staging, then production | every event | high (people can't sign in) | `COURTBOOK-WEB-… - auth: sign-in code could not be sent` | 30 min | Sentry "Send Test Notification", then a synthetic event (method T1) | Resend → Logs, then the dashboard limits (daily cap); Supabase → Auth logs. Tell Main | **Now** |
| N1b | Resend bounces / complaints | — | — | medium | — | — | — | daily look at Resend → Logs during the pilot | **New**: Resend webhooks to an endpoint (a separate decision) |
| N3a | `payment: provider records conflict with a recorded charge` | env where fee payments run | every event | critical (money) | `… - payment: provider records conflict…` | 5 min | synthetic event | Main: `/admin/payments` + `payment_reconciliation_health`; no refund before review | **Now** (reconciliation run) |
| N3b | `payment: reconciliation run needs attention` (unmatched, duplicates, overdue) | same | every event | high | `… - payment: reconciliation run needs attention` | 60 min | synthetic | Main: reconciliation issues list | **Now** (once the sweep is scheduled) |
| N3c | `payment: provider result could not be recorded` (callback / return / status could not record) | same | every event | high | `… - payment: provider result could not be recorded` | 30 min | synthetic | Main: the attempt stays open; the sweep re-checks; uncertain is shown to the player as uncertain | **Now** |
| N3d | `payment: provider unavailable` | same | ≥ 5 events in 1 h (frequency filter) | medium | `… - payment: provider unavailable` | 60 min | 5 synthetic events | provider status; nothing to do in the app | **Now** |
| N3e | Refund processing failure (admin `complete_fee_refund` refused or failed) | — | — | medium | — | — | — | the admin sees it on screen; daily: `fee_refunds_due` older than 7 days | **New**: no event today (a daily read-only check is enough for the pilot) |
| N2a | `account: Apple token not stored` | env with capture on | ≥ 3 in 1 h | medium | `… - account: Apple token not stored` | 60 min | synthetic | Main: capture failures never block sign-in; check the key configuration | **Now** (only once capture is on) |
| N2b | `account: Apple token revocation gave up after 72 hours` · `…revocation failed` · `…key not configured on this server` · `stored Apple token could not be decrypted` · `…revocation outcome not recorded` | env with capture on | every event | high | per message | 60 min | synthetic | Main: `apple_0112_postcheck` P7/P8; the person was told how to stop Apple sharing | **Now** |
| N4a | Deletion worker heartbeat (`deletion-retry` cron monitor) | staging, production | missed or failed check-in (20-min margin) | high | "Deletion worker missed/failed" | — | T2 (an error check-in, as 30 Nov) | Paul: `worker_check`; Main | **Now** (rule 1535309 exists) |
| N4b | `account: deletion step failed` · `account: deletion needs attention` · `account: closing failed` | production (P2 exists); staging copy | every event | high | per message | 5 min | as 30 Nov | `/admin/deletions` | **Now** |
| N4c | Overdue deletion / revocation | both | `worker_check` counts; the 0112 postcheck P7 | high | — | — | read-only actions | as N4b | **Now** (read-only checks); an alert would be **New** (P2 covers held deletions) |
| N5 | API health (`/api/health` not 200) | staging, production | 2 failures in a row, every 5 min | high | (uptime) | — | stop/start a test URL | Vercel status; rollback | **New**: an uptime monitor (Sentry Uptime, if the plan allows, or an external one); not present today |
| N6 | `booking: unexpected error` with `code` in {`42883`, `PGRST202`, `42P01`, `42703`} (a call the database doesn't have: schema/code mismatch) | both | every event | critical after a deployment | `… - booking: unexpected error` | 15 min | synthetic with `code=42883` | **Stop the rollout**; compare `deployed-stages.txt`; Vercel rollback | **Now** (the tag is reported); needs a tag filter `code` in the rule |

**Not proposed:**
- `auth: code exchange failed` (a normal double-open of a link);
- every booking error (A1 already emails new issues);
- the photo backlog (shown on the admin home, #208).

## The operator view (for Paul or a non-developer)

| Look at | When | Healthy | If not | Contact |
|---|---|---|---|---|
| Email from Sentry | when it arrives | none | open the email, note the subject, forward to Main | Main |
| `/admin` home | daily | "No photos waiting for review" (moderators) | review the photos, or pause uploads | moderator |
| `/admin/deletions` | daily | nothing "needs attention" | follow the page's instructions | Main |
| `/admin/payments` → fees to refund | daily once fees are on | empty, or under 7 days | refund in the provider portal, then record it | Paul / Main |
| Resend → Logs | daily during the pilot | delivered | bounced: check the address | Main |
| `https://staging.matchslot.app/api/health` (or production) | when users report problems | 200 | Vercel status page; Main | Main |
| GitHub → Actions → "Staging database" → `worker_check` | weekly | heartbeat under 1 h | Main | Main |
