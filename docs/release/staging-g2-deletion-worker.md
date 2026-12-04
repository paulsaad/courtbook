# G2 on staging: the deletion-retry worker, exact procedure (revised 4 Dec, evening)

**Decision (Paul, 4 Dec):** G2 is verified on staging; it is not deferred to production.

**Status:**
- **Temporary disable: approved** (Paul, 4 Dec, evening). Step G2-D below; Paul performs it.
- **Everything after G2-D:** prepared only. D1 is **not authorized** until the 4 Dec safety checks are accepted. G2-3 onwards need D1.

**Revision (4 Dec, evening).** The earlier text assumed the schedule had never run. That was wrong. See "History" below. The order is now:

**G2-D disable → safety checks accepted → D1 (its own approval) → G2-3 probe → G2-3b repeat the pending-deletion checks → G2-4 one run on the new code → G2-5 re-enable → G2-6 verify → G2-7 record.**

## History (from the project records and Paul's 4 Dec checks)
| When (UTC) | What |
|---|---|
| 24 Nov 17:23:44 | `deletion-retry` (`sch_01M8785Y2H3KDS6QXAWCASPPXW`, Preview, `staging-web`) **enabled** with Paul's approval for the 72-hour reliability trial. Plain Enable, no expiry. |
| 27 Nov | Trial evaluation: 288 of 288 runs, 0 failures. Decision T2: **left enabled**. It then ran through S3–S14 on the old site's code (`3d17d7a`). That code is compatible with every stage up to 0114. |
| 4 Dec | G2-0 (Paul): schedule **Active**. Main's G2 had wrongly assumed it was inactive. D1 alone would have put the 0.6.0 worker code into scheduled runs with no pre-run check. |
| 4 Dec | Safety checks (Paul), see the table below. |
| 4 Dec, time to record | **G2-D: disabled** by Paul (temporary, approved). Configuration and history are kept. |

**Safety checks, 4 Dec (Paul):**

| Check | Result |
|---|---|
| Vercel execution history | 48 runs in the last 12 hours; 0% errors; average 1.18 s |
| `m86_worker_check` (#293, run 47386740595) | heartbeat 3 minutes old; 0 open deletion records; 0 needing attention; all last-run counters 0 |
| `apple_0112_postcheck` (#294, run 47387798956) | 8 of 8 postchecks pass; 0 held, 0 due, 0 retried, 0 overdue |
| SQL audit (read only) | auth users 10; profiles 10; deletion records: 2 `cancelled` (latest 24 Nov 11:10), 2 `done` (latest 29 Nov 13:43) |

**This is the G2-3b baseline:** 10 users, 10 profiles, 2 cancelled, 2 done, nothing open.

**Reconciliation:**
- **The 2 `cancelled` records match approved tests:**
  - 23 Nov, 21:16–21:20 Beirut, account `46740847`: request withdrawn with "Keep my account".
  - 24 Nov, step 2, 13:09–13:10 Beirut (11:10 UTC), the same account: withdrawn.
- **The 2 `done` records do not match a recorded approved test.** No project record, workflow run or report records an app or website deletion that completed on staging. The 27 Nov baseline had none.
  - **Strongest lead (circumstantial).** PR #123, "Profile keyboard (account deletion)", was merged on 29 Nov at 12:30:05. Its over-the-air update `53a7ac18` was published by Mobile update #58, 12:30–12:58. The latest `done` activity is 13:43, 45 minutes later. This suggests a deletion test of that fix on the A17.
  - **Ruled out:**
    - Staging-database runs on 29 Nov: #258 `api` (12:01), #259 read only (12:56), #260 apply (13:33–13:34), #261 smoke (14:09). None runs a deletion.
    - `web_accept` deletes its own deletion records at clean-up.
    - `auth_checks` deletes through the admin API and creates no deletion record.
  - **Needed:** the per-record query and Paul's recognition, below. Until then, the two `done` records are **unexplained**.

**Per-record query (read only; no names or emails).** Supabase staging → SQL Editor:
```sql
select left(subject_id::text, 8) as account, requested_via, status,
       requested_at, closing_at, banned_at, data_removed_at, done_at,
       attempts, last_error, (processed_by is not null) as by_admin
from account_deletions
order by requested_at;
```
For each `done` row, Paul answers **mine / known tester / unknown** from his own testing, never with the e-mail address. Any **unknown** stops G2.

## What it is (from the code and Vercel's documentation)
- **The route:** `GET /api/internal/deletions/retry` (`src/app/api/internal/deletions/retry/route.ts`). Each run:
  - continues closed accounts that are due;
  - turns due old-app requests into closures;
  - raises one alert per record that needs a person;
  - records the worker heartbeat (the app offers one-step closing only while it is under an hour old);
  - runs the 0112 Apple-token retention sweep.

  It answers counts only.
  - Without `CRON_SECRET`, or with one under 32 characters, it answers **503** `{"error":"not_configured"}` and does nothing.
  - With a wrong or missing bearer, it answers **401** `{"error":"unauthorized"}`.
- **The caller** is the Vercel **Schedule** `deletion-retry` in `vercel.json`: `GET`, at `7,22,37,52 * * * *` (UTC, every 15 minutes). Vercel's documentation says:
  - for a path target, Vercel sends `CRON_SECRET` in the `Authorization` header of every request;
  - a static schedule **keeps its enabled or disabled state across deployments**, so D1 does not re-enable it;
  - a run goes to the **current deployment** of the branch;
  - **Run Schedule** works on an inactive schedule and does not change its state.
- **Protection.** Scheduled requests passed Vercel Deployment Protection throughout the trial and since (Paul's 4 Dec history: 0% errors). G2-4 confirms the same for the new deployment.
- **Only one caller (gate, ChatGPT 4 Dec).** The old GitHub workflow "Deletion retries (staging)" (`deletion-retry.yml`) is **disabled** (state `disabled_manually`). It stays disabled; G2 never enables it.

## Steps
**G2-0. Done 4 Dec (read only).**
- `CRON_SECRET` is present (Preview, `staging-web`).
- The probe answered `{"error":"unauthorized"} 401`.
- The schedule was **Active**.

**G2-1. Not needed.** The secret exists. Keep it; never duplicate it.

**G2-D. Disable temporarily (approved, Paul).** Vercel → project **courtbook-staging** → **Observability** → **Schedules** → Environment **Preview**, branch **staging-web** → `deletion-retry` → the menu (⋯) next to **Run Schedule** → **Disable**.
- **Not** "Enable for …", **not** Delete, and no change to `vercel.json` or `CRON_SECRET`. The configuration and the run history stay.
- **Check:** the status shows **Inactive**. Record the time. If the activity log is visible, it shows the disable.
- **Check, about 20 minutes later:** the history shows no run after the disable time. The next slots are minutes 07, 22, 37 and 52.
- **Expected side effects (staging only):**
  - The heartbeat ages past 1 hour. From then, the staging app refuses one-step deletion (`processing_unavailable`), by design.
  - Website deletions still run inline. G2-3b catches any such new record.
  - Sentry Crons `deletion-retry` records missed check-ins.
  - `m86_worker_check` shows an old heartbeat.
- **Undo, if needed before D1:** Enable (plain). The old code then runs again, as it did until today.

**G2-2. D1** (`staging-d1-website.md`). Only after the safety checks are accepted and D1 is separately authorized. The schedule stays Inactive through D1.

**G2-3. Negative check, read only, after D1.** In PowerShell:
`curl.exe -s -w " %{http_code}" https://staging.matchslot.app/api/internal/deletions/retry`
- **Expected:** `{"error":"unauthorized"} 401`. The new route is live and the secret is set.
- `{"error":"not_configured"} 503`: the deployment has no secret. Stop and report.
- An HTML page or a 302: protection is in the way. Stop and report.

**G2-3b. Repeat the pending-deletion checks, right before G2-4 (Paul, 4 Dec).** All read only. Compare with the 4 Dec baseline above.
- **i.** Schedules (Preview, `staging-web`): `deletion-retry` is still **Inactive**, and there has been no run since G2-D.
- **ii.** GitHub → Actions → **Staging database** → `m86_worker_check` (from `int/pilot-26nov-staging`, approved in `staging-db`):
  - **no rows** in the open-records table (every status except done and cancelled);
  - `needing_attention` **0**;
  - the heartbeat is old: the time of the last run before G2-D.
- **iii.** Same workflow → `apple_0112_postcheck`: 8 of 8; P8 `0 held, 0 due, 0 retried`; P7 `0 overdue`.
- **iv.** The SQL audit and the per-record query. Expected:
  - exactly the baseline: 2 cancelled, 2 done, none newer;
  - users and profiles at 10, or a change Paul can account for. D1-3's throwaway accounts are removed after the run.
- **Stop** if any of i–iv differs and Paul can't account for it, or if the two `done` records are not yet reconciled. Send Main counts and statuses only.
- **Then G2-4 at once.** If more than an hour passes, repeat ii–iv.

**G2-4. One manual run on the new code, schedule still inactive.** Same page → `deletion-retry` → **Run Schedule**. Open its history.
- **200** with counts: go to G2-5. The counts should all be 0 (nothing was waiting).
- **401**: stop; do not enable. Send the history entry to Main.
- **500**: the body lists `problems` codes. Send them to Main; do not enable.
- **503**: as in G2-3.

**G2-5. Re-enable.** The menu next to **Run Schedule** → **Enable**: plain Enable, not "Enable for 1 hour".

**G2-6. Verify, read only.**
- **a.** The schedule history: the next slot (minute 07, 22, 37 or 52 UTC) answered **200**.
- **b.** `m86_worker_check`: the heartbeat is **under 1 hour** old; no open records; `needing_attention` 0.
- **c.** Sentry → **Crons** → `deletion-retry`: the latest check-in is **OK**, environment staging.
- **d.** **One hour later:** a–c again. Four scheduled runs, all **200**.
- **e.** `apple_0112_postcheck`: P7 `0 overdue`.

**G2-7. Record:**
- the disable and re-enable times;
- the G2-4 result and the Vercel run times;
- the `m86_worker_check` and `apple_0112_postcheck` outputs;
- the Sentry check-in;
- the reconciliation of the two `done` records.

Main records G2 in `CONFIGURATION.md`.

**Undo (at any point after G2-5):** Disable, as in G2-D. It stops at once, with no redeploy.

**Effects, and why they are safe on staging:**
- the worker only processes **closed** accounts;
- the Apple sweep finds nothing while no token is stored (capture stays off);
- without the Apple variables, revocation is skipped;
- alerts are fixed text with no account id.
