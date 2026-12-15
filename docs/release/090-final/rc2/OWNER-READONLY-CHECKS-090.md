# Owner read-only checks O1–O5 (WS12, Main, 14 Dec)

**One session, about 15 minutes, changes nothing.** Screenshots as counted at the end, no repeats. Never type, paste or photograph
a secret **value**; every page below shows names, dates or on/off only. If a page shows a value, do not capture it: stop
and tell Main which page.

| # | Path | Capture | Must NOT be visible | Why | Blocks |
|---|---|---|---|---|---|
| O1 | GitHub → `paulsaad/courtbook` → Settings → Secrets and variables → Actions → **Repository** secrets and variables | the list of **names** and their "Updated" dates; the Variables tab names and values (variables are not secret) | any secret value (GitHub never shows one); a password manager window | confirms no database URL, service-role key or backup passphrase is a repository-wide secret (they must be environment-only), and that `DAILY_STAGING_BACKUP` is absent or not `on` | **Staging** (the staging workflow's secret guard also refuses this automatically; the screenshot confirms the guard's premise) |
| O2 | Same Settings → **Environments** → `staging-db`, `staging-backup`, `live-db`, `live-backup`, `eas`, `eas-live`, `staging-deletion-retry` | per environment: **Required reviewers = paulsaad**, **"Allow administrators to bypass" off**, deployment branches rule, and the list of secret **names** | secret values; any reviewer other than Paul | the approval gate is the only thing between a modified workflow and a database; two Claude sessions on Paul's account are not a second reviewer | `staging-db`, `staging-backup`: **Staging**. `live-db`, `live-backup`, `eas-live`: **Production** |
| O3 | Vercel → `courtbook-staging` → Settings → Environment Variables (Preview and Production scopes) | variable **names** and which scopes; for the switches, the value column only where Vercel shows plain text | values of `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `GMAIL_APP_PASSWORD`, `PHOTO_SCREENING_KEY`, `NOTIFY_WEBHOOK_SECRET` (keep them "Sensitive"/hidden) | the switches must be off: `PUSH_ENABLED` absent or not `1`; `EXPO_ACCESS_TOKEN` and `SUPABASE_PUSH_SENDER_JWT` absent; `NEXT_PUBLIC_PHOTO_UPLOADS` absent or not `on`; `NATIVE_PAYMENTS` absent or not `1`; `NEXT_PUBLIC_DESK_LEGACY_BOOKING` and `NEXT_PUBLIC_UNQUOTED_BOOKING` absent or not `1` | **Staging** (before the 0.9.0 website is deployed there) |
| O4 | Vercel → the **live** project → the same page | same as O3 | same as O3 | same switches off on the live website | **Production** |
| O5 | Healthchecks.io (the auth-mail monitor's account) → Checks; Sentry → Settings → Subscription | the check list with status; Sentry plan name and cron monitor count | ping URLs (each check's address is a secret-like link: crop it); API keys | confirms the existing monitors are up and the plan limits the monitoring design assumes (Healthchecks free 20 checks; Sentry Developer, 1 cron monitor) | **Neither** (information; push stays off) |

**Online payment** is not a variable to check: the staging preflight of every 0.9.0 file STOPs if a non-demo club takes
money online or a real online payment happened in the last day (`supabase/live/c090_*_preflight.sql`).

Screenshots: O1 one, O2 one per environment (seven), O3 one, O4 one, O5 two. Send them in one message. Main replies with one line per item: OK, or what differs and what to do.
