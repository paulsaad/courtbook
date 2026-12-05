# G2 on staging: the deletion-retry worker, exact procedure (revised 4 Dec, evening)

## G2 record (G2-7), 5 Dec 2026: CLOSED and accepted (Paul)

The deletion worker is **verified operational on staging**.

**State:** `deletion-retry` is **Active** on courtbook-staging (Preview, `staging-web`), enabled by Paul (Part C, after 12:07 and before 12:22 UTC). The worker serves the D2 website `f0cf203a` (0.7.0), whose worker code is identical to 574867e9 and b70db2f3.

| Part | When (UTC) | Evidence | Result |
|---|---|---|---|
| A, read only | 11:43–11:50 | probe `{"error":"unauthorized"} 401` (Paul); schedule Disabled (Paul); `m86_worker_check` #297: last run 2026-12-04 17:37:36, `app_deletion_open` f, counters 0, no open records, needing_attention 0; `apple_0112_postcheck` #298: 8/8, 0 overdue/held/due/retried; SQL: 10 users, 10 profiles, 2 cancelled + 2 done (the reconciled baseline) | pass |
| B, one manual run, schedule disabled | 11:59:33 | Vercel: one manual run, **200**, 1.02 s, 0% errors, still Disabled (Paul); #299: last run 11:59:36, `app_deletion_open` t, counters 0, no open records, needing_attention 0; #300: 8/8, 0 overdue | pass |
| C, plain Enable | before 12:22 | Active, next run shown, 0% errors (Paul) | done |
| D-a/b/c, first scheduled run | 12:22:43 | Vercel **200** (Paul); #301: last run 12:22:45, counters 0, no open records, needing_attention 0, `app_deletion_open` t; Sentry Crons check-in OK 12:22:45, the earlier missed-check-in issue resolved (Paul) | pass |
| D-d/e, one hour | 12:22, 12:37, 12:52, 13:07 | #302 (approved 13:13): last run **13:07:45**, counters 0, no open records, needing_attention 0, `app_deletion_open` t; #303: 8/8, **0 overdue**, 0 held/due/retried | **pass**: Paul confirmed all four Vercel runs 200; ChatGPT verified the Sentry check-ins and #302/#303 |

**Not done on purpose:** no deletion was processed (none was pending), and no account-deletion test ran during G2.

**Undo at any time:** Vercel → Schedules → `deletion-retry` → ⋯ → Disable (immediate, no redeploy).

**Effect from now on (staging):**
- the staging app's one-step deletion is open again (heartbeat under 1 hour);
- website deletions still run inline;
- the Apple retention sweep runs every 15 minutes (nothing is stored; capture is off).

**After a later staging website deployment (D3 onward), recheck only:**
- the probe answers 401;
- the next scheduled run answers 200;
- `m86_worker_check` shows a fresh heartbeat.


**Decision (Paul, 4 Dec):** G2 is verified on staging; it is not deferred to production.

**Status:**
- **Temporary disable: done** (Paul, 4 Dec, evening). `deletion-retry` is **Disabled** on Preview / `staging-web`. No other configuration was changed.
- **Safety checks: accepted** (Paul, 4 Dec). This covers the historical deletion audit, `m86_worker_check` and `apple_0112_postcheck`. All four deletion records are reconciled.
- **D1: done** (Paul's approval). `staging-web` = b70db2f3 since 4 Dec 18:03 UTC; `deployed_accept` (#295) passed. The schedule stayed Disabled through D1.
- **Next: G2-3 to G2-7, in four separately approved parts (Paul, 5 Dec):**

  | Part | Steps | What it does | Approval |
  |---|---|---|---|
  | A | G2-3, G2-3b | read-only verification | "G2 Part A authorized" |
  | B | G2-4 | one manual run (Run Schedule); the schedule stays Inactive | "G2 Part B authorized" |
  | C | G2-5 | enable the schedule (plain Enable) | "G2 Part C authorized: enable deletion-retry on staging" |
  | D | G2-6, G2-7 | read-only verification after enabling, then the record | "G2 Part D authorized" |

- **Code identity (checked 5 Dec, read only).**
  - The accepted staging deployment `staging-web` = b70db2f3 and the 0.6.0 build head `int/pilot-26nov-staging` = 574867e9 (tree 240be151) differ in three app files only (#233).
  - `src/`, `vercel.json` and `supabase/` are identical (`git diff --quiet origin/staging-web origin/int/pilot-26nov-staging -- src vercel.json supabase`).
  - So the worker G2 verifies is the worker in 574867e9. No website redeployment is needed.

**Revision (4 Dec, evening).** The earlier text assumed the schedule had never run. That was wrong. See "History" below. The order is now:

**G2-D disable → safety checks accepted → D1 (its own approval) → G2-3 probe → G2-3b repeat the pending-deletion checks → G2-4 one run on the new code → G2-5 re-enable → G2-6 verify → G2-7 record.**

## History (from the project records and Paul's 4 Dec checks)
| When (UTC) | What |
|---|---|
| 24 Nov 17:23:44 | `deletion-retry` (`sch_01M8785Y2H3KDS6QXAWCASPPXW`, Preview, `staging-web`) **enabled** with Paul's approval for the 72-hour reliability trial. Plain Enable, no expiry. |
| 27 Nov | Trial evaluation: 288 of 288 runs, 0 failures. Decision T2: **left enabled**. It then ran through S3–S14 on the old site's code (`3d17d7a`). That code is compatible with every stage up to 0114. |
| 4 Dec | G2-0 (Paul): schedule **Active**. Main's G2 had wrongly assumed it was inactive. D1 alone would have put the 0.6.0 worker code into scheduled runs with no pre-run check. |
| 4 Dec | Safety checks (Paul), see the table below. |
| 4 Dec, evening | **G2-D: disabled** by Paul (temporary, approved). Configuration and history are kept; nothing else changed. The Activity log's disable time was not recovered. |
| 4 Dec, verified by Paul | Still **Disabled**. Latest execution: **18:37:34 as displayed in Vercel** (dashboard local time). No execution after the disable, over more than 20 minutes; no next run scheduled; error rate 0%. |
| 4 Dec 18:03 UTC | **D1**: `staging-web` fast-forwarded `3d17d7a` → `b70db2f3`, with Paul's approval. The schedule stays Disabled until G2. |

**Safety checks, 4 Dec (Paul):**

| Check | Result |
|---|---|
| Vercel execution history | 48 runs in the last 12 hours; 0% errors; average 1.18 s |
| `m86_worker_check` (#293, run 47386740595) | heartbeat 3 minutes old; 0 open deletion records; 0 needing attention; all last-run counters 0 |
| `apple_0112_postcheck` (#294, run 47387798956) | 8 of 8 postchecks pass; 0 held, 0 due, 0 retried, 0 overdue |
| SQL audit (read only) | auth users 10; profiles 10; deletion records: 2 `cancelled` (latest 24 Nov 11:10), 2 `done` (latest 29 Nov 13:43) |

**This is the G2-3b baseline:** 10 users, 10 profiles, 2 cancelled, 2 done, nothing open.

**Per-record audit (Paul, 4 Dec, read only).** There are 4 records:

| Account | Status | Requested (UTC) | Finished (UTC) | Via | Attempts / error / admin |
|---|---|---|---|---|---|
| `46740847` | cancelled | 23 Nov, about 19:16 | withdrawn about 19:20 | app | n/a |
| `46740847` | cancelled | 24 Nov, about 11:09 | withdrawn 11:10 | app | n/a |
| `46740847` | **done** | 29 Nov 13:27:27 | 29 Nov 13:28:17 | app | 1 / none / no |
| `689d9e32` | **done** | 29 Nov 13:32:39 | 29 Nov 13:43:17 | app | 1 / none / no |

**All four records are reconciled** (Paul, 4 Dec).

**Reconciliation:**
- **The cancelled records:** both are approved tests on the known test account `46740847`, withdrawn with "Keep my account".
- **Done, `46740847`: reconciled.** It is the known test account.
  - It was deleted from the app on 29 Nov, after PR #123, the deletion keyboard fix. That fix was merged at 12:30:05 and went out as OTA `53a7ac18` (Mobile update #58, 12:30–12:58).
- **Done, `689d9e32`: reconciled.** Paul confirmed explicitly (4 Dec) that it was his own Samsung A17 test on 29 Nov, as was `46740847`'s deletion.
- **Both were processed by the scheduled worker, not inline.**
  - The app closes an account through the database only; it does not call the website (`mobile/lib/accountClosing.ts` at `53a7ac18`).
  - In the trial, Vercel fired every run 6 min 14 s after its slot, and Sentry checked in about 3 s later.
  - 13:28:17 is slot 13:22's run (13:28:14 + 3 s); 13:43:17 is slot 13:37's run.
  - Each finished in one attempt with no error and no admin.
  - **This is the first evidence that the scheduled worker completes real app deletions end to end**, on the old code (`3d17d7a` line).
- **Ruled out as the source:**
  - staging-db runs on 29 Nov: #258 `api`, #259 read only, #260 apply (ended 13:34), #261 smoke (14:09);
  - `web_accept`, which deletes its own deletion records at clean-up;
  - `auth_checks`, which creates no deletion record.

**Per-record query (read only; no names or emails).** Supabase staging → SQL Editor. Used again at G2-3b iv:
```sql
select left(subject_id::text, 8) as account, requested_via, status,
       requested_at, closing_at, banned_at, data_removed_at, done_at,
       attempts, last_error, (processed_by is not null) as by_admin
from account_deletions
order by requested_at;
```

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

**G2-D. Disable temporarily: DONE 4 Dec (Paul).** Vercel → project **courtbook-staging** → **Observability** → **Schedules** → Environment **Preview**, branch **staging-web** → `deletion-retry` → the menu (⋯) next to **Run Schedule** → **Disable**.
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
- **iv.** The SQL audit and the per-record query. Expected (D1-3's `deployed_accept` removes its own throwaway accounts and deletion records at clean-up, so the baseline holds):
  - exactly the four rows above: 2 cancelled, done `46740847` and `689d9e32`, and nothing newer;
  - users and profiles at 10, or a change Paul can account for. D1-3's throwaway accounts are removed after the run.
- **Stop** if any of i–iv differs and Paul can't account for it. Send Main counts and statuses only.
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
- the reconciliation (accepted 4 Dec: all four records are Paul's own tests).

Main records G2 in `CONFIGURATION.md`.

**Undo (at any point after G2-5):** Disable, as in G2-D. It stops at once, with no redeploy.

**Effects, and why they are safe on staging:**
- the worker only processes **closed** accounts;
- the Apple sweep finds nothing while no token is stored (capture stays off);
- without the Apple variables, revocation is skipped;
- alerts are fixed text with no account id.
