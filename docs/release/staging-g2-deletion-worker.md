# G2 on staging: the deletion-retry worker, exact procedure (revised 5–6 Dec, overnight: R0 results, R1–R3 executable)

## G2 status, 6 Dec 2026 (late afternoon): R0–R3 PASSED; two final checks outstanding

| Step | Result (Paul; independently verified by ChatGPT) |
|---|---|
| R0-f worker check `disabled` (workflow #308) | **PASS** |
| R1 plain enable; R2-3 inspect | **active, no `activeUntil`** |
| R2-1 / R2-5 scheduled runs | **3 consecutive successes**: 12:22, 12:37, 12:52 UTC |
| Worker check `active` (workflow #309) | **PASS**: heartbeat 7.3 min, gate open, 0 pending deletions, 0 needing attention |
| R3-d Sentry recovery | **recovered**; issue 71983886 resolved |
| R3-a alert triggers | new issues, resolutions, escalations **and regressions** (the reopening case is covered) |
| R3-b controlled email | **received**. Both Sentry projects route to the public contact mailbox; routine personal categories are off; important operational alerts are kept |
| Cause of the 5 Dec stop | a 1-hour enable: strongly supported by the history, **not conclusively established**. Recorded as such; G2 does not depend on it |

**Outstanding before G2 is accepted:**
1. **Continued operation:** a later `m86_worker_check` `active` (several hours after #309), with the heartbeat still under 35 min and the Vercel executions list showing no gap since 12:22 UTC.
2. **Apple retention:** the 0112 sweep check, `apple_0112_postcheck` with P7 `0 overdue` (G2-6e).

After both, G2 is accepted. Then:
- account-deletion device tests may resume (with separate approval);
- once #289, which contains #252's worker check, is merged into `int/pilot-26nov-staging`, the `rel/g2-worker-check` environment rule is removed (section below).

## G2 status, 6 Dec 2026 (overnight; superseded)

**G2 is not accepted.** Account-deletion device tests stay paused until it is. No schedule change has been made since the stop at 5 Dec ~13:22 UTC, and none is made overnight.

**R0 so far (Paul, 5 Dec evening):**

| R0 item | Result |
|---|---|
| d. `m86_worker_check`, `disabled`, run #307 from `rel/g2-worker-check` at **4da77895** ([run](https://github.com/paulsaad/courtbook/actions/runs/47573203888)) | **PASS (expected disabled)**: last run 520.5 min ago, gate closed, 0 needing attention |
| b. Schedules page (Preview, `staging-web`) | **Disabled**; last success ~13:07 UTC |
| c. Sentry Crons `deletion-retry` | missed check-ins recorded |
| e. Probe | **401** (route live, secret set) |
| a. Activity history | **not obtained**: the dashboard navigation did not reach it. Replaced below by the CLI (R0-a2); do not repeat the dashboard route |
| c'. Sentry email | **not tested**: replaced by the controlled test in R3-b |

**What is known about the cause.**
- **No deployment to `staging-web` between 11:08 and the D3 push after 13:26.** The branch went from `f0cf203a` (D2, committed 11:08:43) straight to `8e696abf` (D3, committed 13:26:28). So no deployment created, re-created or changed the schedule before the 13:22 slot. A re-created Preview schedule would start inactive; that cause is ruled out for this stop.
- **The code cannot change the schedule.** The repository has no `@vercel/schedules` SDK call; `vercel.json` only declares the static schedule. (SDK changes made by deployed code are the one kind Vercel does not log.)
- **Remaining explanations**, and the evidence that tells them apart:

| Hypothesis | Predicts in R0-a2 (Activity) | Predicts in R0-a3 (executions) |
|---|---|---|
| H1. A timed enable expired (dashboard **Enable for 1 Hour**, or CLI or SDK with an end time) | a `schedule-enabled` event at time T, with T between the 12:07 and 12:22 slots; no `schedule-disabled` event | runs at 12:22, 12:37, 12:52 and 13:07; nothing after T + 1 h |
| H2. A person or integration disabled it | a `schedule-disabled` event between 13:07:45 and ~13:37, with an actor | the last run before that event; nothing after it |
| H3. Unexplained (no matching event) | neither of the above | as observed |

- H1 fits everything seen so far, but **is not assumed**. If R0-a2 shows H2, record who. If it shows H3, record it as unexplained. In every case, R2-3 proves the new enable is permanent, so G2 does not depend on the cause.
- **Why the 13:22 slot can show `unavailable`:** Vercel's CLI documentation says a run is `unavailable` when Vercel has no recorded function request. That fits a slot that was planned and then not delivered (for example, if a window closed between 13:07 and 13:22). It is not proof of a cause.

### Tomorrow, in one sitting (about 1 h 45 min; each step separately authorized)

| # | Step | Changes anything? | Pass |
|---|---|---|---|
| 1 | R0-a2/a3/a4: Vercel CLI reads | No | files saved; events recorded |
| 2 | R0-f: `m86_worker_check` `disabled`, from `rel/g2-worker-check` | No | PASS; open-records table empty |
| 3 | **R1: plain enable** (CLI or dashboard) | **Yes (schedule)** | n/a |
| 4 | R2-3: `schedules inspect` | No | `"state": "active"`, **no `activeUntil`** |
| 5 | Wait for the next slot (≤ 30 min), then R2-1: executions + `m86_worker_check` `active` | No | a 200 run; PASS |
| 6 | R3-d: Sentry check-in OK, issue resolved | No | resolved |
| 7 | R3-a/b: alert configuration; **Send Test Notification** | No (test only; do not save) | email arrives |
| 8 | ≥ 60 min after step 5: R2-5 | No | 4 consecutive 200 runs; PASS again |
| 9 | G2 accepted: Main records it; the branch rule stays until #252 is merged (section "Removing the environment rule") | No | n/a |

### Setup on Paul's computer (once; changes nothing on Vercel)

PowerShell. This needs Node.js (already used for earlier steps). The folder is a throwaway one.

```
mkdir $env:TEMP\g2 -Force; cd $env:TEMP\g2
npx vercel@latest login
npx vercel@latest link --project courtbook-staging
```

- `login` opens the browser. Sign in as yourself. The token stays on your computer; never paste it anywhere.
- `link` asks which scope: choose the one that owns **courtbook-staging**. It writes a `.vercel` folder in this folder only.
- From here on, run **only** the commands written below. In particular, no `enable` without the R1 authorization, and never `disable`, `invoke`, `--for` or `--until` unless a step says so.

### R0, completion (read only)

**R0-a2. Activity events for the schedule (replaces the dashboard route).** The CLI reads the same Activity Log as the dashboard, with exact times.

```
npx vercel@latest activity --type schedule-created,schedule-updated,schedule-deleted,schedule-enabled,schedule-disabled,schedule-invoked --since 2026-12-03T00:00:00Z --limit 100 --json > activity-project.json
npx vercel@latest activity --all --type schedule-created,schedule-updated,schedule-deleted,schedule-enabled,schedule-disabled,schedule-invoked --since 2026-12-03T00:00:00Z --limit 100 --json > activity-team.json
(Get-Content activity-team.json | ConvertFrom-Json).events | Select-Object type, createdAt, text | Format-Table -AutoSize -Wrap
```

- The first command reads the linked project's events; the second reads the whole scope, in case schedule events are not tagged with the project.
- **Record** every event on 4 and 5 Dec: type, time (UTC), and the text. Does any `schedule-enabled` event mention an end time or duration? Is there any `schedule-disabled` event between 13:00 and 13:40 on 5 Dec, and by whom?
- **Send Main** the table, with email addresses removed. If a column is empty, open the file and copy that event's time field instead.
- **Expected events:** the 4 Dec disable (G2-D), the 5 Dec manual run (G2-4), the 5 Dec enable (G2-5). If even the 4 Dec disable is missing, note it: the log is then incomplete for this project and can only support a conclusion, not decide it.
- **If `activity` refuses** (for example, permissions), record the message and continue. G2 does not depend on it.

**R0-a3. What Vercel did at each slot on 5 Dec.**

```
npx vercel@latest schedules executions list deletion-retry --git-branch staging-web --since 2026-12-05T11:30:00Z --until 2026-12-05T14:30:00Z --sort asc --limit 100 --json > executions-5dec.json
npx vercel@latest schedules executions list deletion-retry --git-branch staging-web --since 2026-12-05T11:30:00Z --until 2026-12-05T14:30:00Z --sort asc --limit 100
```

- **Record** each run's time and outcome. Expected: 200 runs from the slot after the enable through 13:07, then the 13:22 slot `unavailable` or absent, and nothing after.

**R0-a4. The schedule as it is now.**

```
npx vercel@latest schedules inspect deletion-retry --git-branch staging-web --json > inspect-before.json
type inspect-before.json
```

- Expected: `"state": "inactive"` (or the CLI's equivalent wording), no `activeUntil`.
- **Stop** if it shows `active`: something else enabled it. Report to Main; do not continue.

**R0-f. Right before R1 (read only).** GitHub → Actions → **Staging database** → Run workflow:
- **Use workflow from:** `rel/g2-worker-check`; **action** `m86_worker_check`; **worker_expected** `disabled`.
- Approve **staging-db**. Check that the run shows commit **4da77895**.
- **Pass:** `WORKER CHECK PASS (expected disabled)`, `needing_attention` 0, and **no rows** in the open-records table.
- **Stop** if there are open records you cannot account for. Enabling the worker would process them: decide first.
- Valid for one hour. If R1 happens later, run it again.

### R1. Plain enable (Paul; needs "G2 R1 authorized")

Use **one** of these two ways. The CLI is preferred: it has no timed option to pick by mistake.

- **CLI (preferred):**
  ```
  npx vercel@latest schedules enable deletion-retry --git-branch staging-web
  ```
  Vercel's documentation: enabling **without** `--for` or `--until` keeps the schedule active indefinitely and clears any end time.
- **Dashboard:** project **courtbook-staging** → **Observability** → **Schedules** → Environment **Preview**, branch **staging-web** → `deletion-retry` → the menu next to **Run Schedule** → **Enable**. Not **Enable for 1 Hour**, **6 Hours** or **24 Hours**.

Record the time (UTC). Do not use **Run Schedule** / `invoke`: the next slot is the test.

### R2. Verify, read only

**R2-3. Permanence, at once after R1 (decisive).**

```
npx vercel@latest schedules inspect deletion-retry --git-branch staging-web --json > inspect-after.json
type inspect-after.json
```

- **Pass:** `"state": "active"` and **no `activeUntil` field**.
- **If there is an `activeUntil`:** run the R1 CLI command once more (same authorization; it clears the end time), then inspect again. If it is still there, **stop** and report.
- This proves the state now. It cannot prove that nobody changes it later; R2-5 and the Activity Log cover that.

**R2-1. The first slot after R1.** Slots are at minutes 07, 22, 37 and 52 UTC. Vercel may start a run up to 15 minutes after its slot. So wait until **35 minutes after the first slot that follows R1**, then:

```
npx vercel@latest schedules executions list deletion-retry --git-branch staging-web --since 1h
```

- **Pass:** one run since R1, outcome success (200).
- Then `m86_worker_check` from `rel/g2-worker-check` with **worker_expected `active`**.
  - **Pass:** `WORKER CHECK PASS (expected active)`: heartbeat at most **35 minutes** old (threshold unchanged), gate open, `needing_attention` 0.

**R2-2. Activity record of R1.** Re-run the R0-a2 command. **Pass:** a `schedule-enabled` event at the R1 time, with no end time.

**R2-5. Consecutive runs, 60 minutes or more after R2-1.**
- Re-run the executions command with `--since 2h`. **Pass:** every slot since R1 has a successful run, **at least four in a row**, no `unavailable`, no error.
- Run `m86_worker_check` `active` again. **Pass** again. Two passes about an hour apart show the heartbeat keeps moving.
- Then `apple_0112_postcheck`: P7 `0 overdue` (G2-6e).

**Expected answer of each run (unchanged code, D3 website):** 200 with counts only, all zero, because nothing is waiting: `{"done":0,"held":0,"skipped":0,"failed":0,"lease_lost":0,"remaining":0,"alerts":0,…}`. Vercel's execution list shows the status, not the body. The worker check is how the database confirms it.

### R3. Sentry: recovery and alert delivery

**R3-d. Recovery (read only), after R2-1.** Sentry → **Crons** (or **Monitors**) → `deletion-retry`, environment **staging**:
- the latest check-in is **OK**, at the R2-1 run time;
- the missed-check-in issue opened after 13:22 on 5 Dec is **resolved** (`recoveryThreshold` 1). Record the time.

**R3-a. Which alert would notify (read only).** Sentry → **Monitors** → **Alerts** (older layout: **Alerts**). Find the alert whose source includes the `deletion-retry` monitor or the whole project, and whose environment includes `staging` (or all environments). Record:
- its **triggers**. It must fire on **"a new issue is created"** *and* on **"the issue changes state from resolved to unresolved"**. The monitor's issue was resolved after the 4 Dec outage, so the 5 Dec stop may have come back as the same issue reopening rather than a new issue. An alert with only the first trigger would have stayed silent. This may explain why no email was seen;
- its **action**: email to whom;
- its **throttle** (action interval).
- **If no alert covers the monitor,** or the reopening trigger is missing: stop R3. Missed check-ins then create issues and notify nobody. Main prepares the exact change for approval; changing the alert is a configuration change, not part of R3.

**R3-b. Controlled email test.** In that alert's edit page, on its If/Then block → **Send Test Notification**.
- **Pass:** the email arrives at the address in the action. Record the time; check the spam folder too.
- **Leave the page without saving.** The test changes nothing.
- If nothing arrives within 10 minutes, check your Sentry **personal notification settings**: issue alerts by email must be on. Record what you found. Do not change anything else.

**R3-c. End to end (record only).** Did any email arrive for the 5 Dec issue? Yes: the whole path is shown. No, with R3-a showing only the "new issue" trigger: explained. No, with both triggers present: delivery is broken; report.

**What R3 does not cover:** the "deletion needs attention" alert (a separate rule; `docs/ops/m2-deletion-alert-proposal.md`), and the new notice-delivery alerts (0119; separate).

### Stop conditions and recovery

| Seen | Do |
|---|---|
| R0-a4 or R0-f shows the worker active before R1 | Stop. Something else runs it. Report |
| R0-f open records you cannot account for | Stop before R1 |
| `activeUntil` after the second plain enable | Stop. Report |
| First run 401 | Secret mismatch: no work is done and no heartbeat is written. Stop; leave the schedule as it is; report the run |
| First run 503 | No `CRON_SECRET` on the deployment. Stop; report |
| Run 500 | Read the `problems` codes in the run's response if Vercel shows them; send them. Two 500s in a row: **Disable** (below) and report |
| `unavailable` for a slot after R1 | Stop; report the time. Run the R2-3 inspect again |
| `m86_worker_check` `active` fails | Send the log lines (counts only). Do not start deletion tests |
| Any `done` above 0 when R0-f showed no open records | **Disable** at once; report |

**Disable (undo, at any time):** the CLI `npx vercel@latest schedules disable deletion-retry --git-branch staging-web`, or the dashboard menu → **Disable**. It stops at once, with no redeploy. Nothing is lost: due records wait, and **Retry now** on `/admin/deletions` still works. Effect while disabled: after an hour the staging app refuses one-step deletion (`processing_unavailable`), by design.

### G2 is accepted again only when
- R0-a2/a3/a4 and R0-f recorded;
- R1 done;
- **R2-3 passes** (active, no `activeUntil`), and R2-1 and R2-5 pass;
- R3-d shows recovery, and R3-b shows a delivered test email. R3-a must show an alert that covers both a new issue and a reopened one, or Paul explicitly accepts the gap until it is fixed.

Main then records the result here and in `CONFIGURATION.md`, with the cause classified as H1, H2 or H3 from R0-a2/a3.

### Removing the environment rule for `rel/g2-worker-check`

**Why it exists:** `staging-db` allows only named branches. `rel/g2-worker-check` (4da77895, byte-identical to #252's reviewed head) was added on 5 Dec, so the new worker check could run before #252 is merged. Main never pushes to that branch.

**When to remove it:** after G2 is accepted **and** after #252's check is available from a branch `staging-db` already allows (that is, #252 merged into `int/pilot-26nov-staging`, separately authorized). Removing it earlier leaves only the old check, which cannot fail on a stale heartbeat.

**How (Paul; a settings change):**
1. GitHub → **Settings** → **Environments** → **staging-db** → **Deployment branches and tags**.
2. Find the rule **`rel/g2-worker-check`** (type Branch) → the menu or delete icon on its row → **Delete** / **Remove**. Confirm.
3. Change nothing else: keep the required reviewers and every other rule.

**Check, read only:**
- Run the workflow from `rel/g2-worker-check` once (`m86_worker_check`, `disabled` or `active`). **Pass:** GitHub refuses it before any step ("not allowed to deploy to staging-db due to environment protection rules"). No approval is requested and nothing runs.
- Run it from `int/pilot-26nov-staging` with `active`. **Pass:** it runs, shows the new check's wording (`WORKER CHECK PASS (expected active)`), and passes.

**Afterwards:** the branch itself can stay (harmless without the rule) or be deleted by Paul. Main does not delete it.

### The worker check (#252; available now from `rel/g2-worker-check`)
- `m86_worker_check` needs `worker_expected`: **active** fails on no heartbeat, a heartbeat older than 35 minutes, one in the future, a closed gate or deletions needing attention; **disabled** fails if the worker ran in the last 35 minutes; **unset** (the default) always fails.
- A green **active** run proves a recent run only. It cannot show whether the schedule will keep running; R2-3 does.

### Earlier R0–R3 text (5 Dec afternoon)
Superseded by the sections above; the earlier text is in the history of this file (commit d60c1f58). The heartbeat threshold reasoning (35 minutes: two 15-minute slots with up to 15 minutes of jitter each, plus 5 minutes of margin) and the deployment safeguard (#252: `deployed_accept` requires `worker_expected`; D1c probes the route for 401) are unchanged.

## Superseded record (G2-7), 5 Dec 2026, earlier: "CLOSED and accepted". Withdrawn: see above

The evidence below remains true for what it measured (the worker answered 200 on four slots and recorded heartbeats). It does not show that the schedule stayed enabled.

**State as recorded then:** `deletion-retry` Active on courtbook-staging (Preview, `staging-web`), enabled by Paul (Part C, after 12:07 and before 12:22 UTC); D2 website `f0cf203a` (0.7.0), worker code identical to 574867e9 and b70db2f3.

| Part | When (UTC) | Evidence | Result |
|---|---|---|---|
| A, read only | 11:43–11:50 | probe `{"error":"unauthorized"} 401` (Paul); schedule Disabled (Paul); `m86_worker_check` #297: last run 2026-12-04 17:37:36, `app_deletion_open` f, counters 0, no open records, needing_attention 0; `apple_0112_postcheck` #298: 8/8, 0 overdue/held/due/retried; SQL: 10 users, 10 profiles, 2 cancelled + 2 done (the reconciled baseline) | pass |
| B, one manual run, schedule disabled | 11:59:33 | Vercel: one manual run, **200**, 1.02 s, 0% errors, still Disabled (Paul); #299: last run 11:59:36, `app_deletion_open` t, counters 0, no open records, needing_attention 0; #300: 8/8, 0 overdue | pass |
| C, Enable | before 12:22 | Active, next run shown, 0% errors (Paul). **Whether it was plain Enable or a timed option was not recorded** | not verified |
| D-a/b/c, first scheduled run | 12:22:43 | Vercel **200** (Paul); #301: last run 12:22:45, counters 0, no open records, needing_attention 0, `app_deletion_open` t; Sentry Crons check-in OK 12:22:45 | pass |
| D-d/e, one hour | 12:22, 12:37, 12:52, 13:07 | #302: last run **13:07:45**, counters 0, no open records, needing_attention 0; #303: 8/8, **0 overdue** | pass for that hour only |
| After D3 | 13:22 onward | Schedule Disabled; 13:22 Unavailable; #304 green with a 146-minute heartbeat | **fail**: G2 reopened |

**Not done on purpose:** no deletion was processed (none was pending), and no account-deletion test ran during G2.

**Undo at any time:** Vercel → Schedules → `deletion-retry` → ⋯ → Disable (immediate, no redeploy).

**After a later staging website deployment, recheck:**
- the probe answers 401;
- the next scheduled run answers 200;
- `m86_worker_check` with `worker_expected` = active passes;
- the schedule page still shows Active with no end time.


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

**G2-5. Re-enable.** The menu next to **Run Schedule** → **Enable**: plain Enable, not "Enable for 1 Hour", "6 Hours" or "24 Hours". Check at once that the page shows no end time. (Now done as R1 above.)

**G2-6. Verify, read only.**
- **a.** The schedule history: the next slot (minute 07, 22, 37 or 52 UTC) answered **200**.
- **b.** `m86_worker_check` with `worker_expected` = **active** passes (heartbeat at most 35 minutes old; gate open; `needing_attention` 0).
- **c.** Sentry → **Crons** → `deletion-retry`: the latest check-in is **OK**, environment staging.
- **d.** **One hour later:** a–c again. Four scheduled runs, all **200**. **Not sufficient on its own:** permanence needs R2 (3) or (4).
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
