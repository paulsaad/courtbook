# G2 on staging: the deletion-retry worker, prepared for its first operational verification (4 Dec)

**Decision (Paul, 4 Dec):** G2 is verified on staging; it is not deferred to production.

**Status:** prepared only. No variable is set, no schedule is enabled, nothing is deployed. Each step below is Paul's, in order. The first three need the D1 deployment, because the route must run the candidate's code with 0112 applied.

## What it is (from the code and Vercel's documentation)
- **The route:** `GET /api/internal/deletions/retry` (`src/app/api/internal/deletions/retry/route.ts`). Each run:
  - continues closed accounts that are due;
  - turns due old-app requests into closures;
  - raises one alert per record that needs a person;
  - records the worker heartbeat (the app offers one-step closing only while it is under an hour old);
  - runs the 0112 Apple-token retention sweep.
  It answers counts only.
- **The caller** is the Vercel **Schedule** `deletion-retry` in `vercel.json` (every 15 minutes), with `Authorization: Bearer <CRON_SECRET>`.
  - Without `CRON_SECRET`, or with one under 32 characters, the route answers **503** and does nothing.
  - With a wrong or no bearer, it answers **401**.
- **On a Preview branch** (staging stays Preview after the 4 Dec protection exception), Vercel creates a static schedule **inactive**, so it must be enabled for branch `staging-web`. Once enabled it stays enabled across later deployments (Vercel Schedules documentation; **not yet observed on this project**).
- **Hobby plan:** at most once every 15 minutes, within a 15-minute window.
- **Monitoring:** a run that passed the bearer check sends Sentry cron check-ins for the `deletion-retry` monitor (in progress, then ok or error). A stopped schedule shows as missed.

## Steps (Paul; each its own approval)
1. **Before D1, set the secret:** Vercel → project **courtbook-staging** → Settings → **Environment Variables** → Add.
   - Name `CRON_SECRET`; environment **Preview**, branch **staging-web** only.
   - Value: 64 random hexadecimal characters from the system's secure generator. In PowerShell (any version), run:
     `$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | % { $_.ToString('x2') })`
     Then copy the result into the field. **Don't paste it anywhere else,** and never into chat.
   - Save. It takes effect from the next deployment, so it must be set before D1.
2. **D1** (the staging deployment of the approved candidate), as in the staging execution plan.
3. **Enable the schedule:** Vercel → courtbook-staging → **Schedules** → choose branch **staging-web** → `deletion-retry` → **Enable**. Then press **Run Schedule** once to start straight away.
4. **Verify** (read only):
   - **a.** Vercel → Schedules → `deletion-retry` → history: the run answered **200**. (A **500** lists `problems` codes: send them to Main. A **503** means `CRON_SECRET` is missing: redo step 1 and redeploy.)
   - **b.** GitHub → Actions → **staging-db** → `m86_worker_check` (read only): the last worker run is **under 1 hour** old, with counts of open deletion records by status.
   - **c.** Sentry → **Crons** → `deletion-retry`: the latest check-in is **OK**, environment staging.
   - **d.** **Negative:** in PowerShell, run
     `curl.exe -s -o NUL -w "%{http_code}" https://staging.matchslot.app/api/internal/deletions/retry`
     Expected **401**: the route refuses a caller without the secret. **503** would mean the secret isn't set.
   - **e.** **One hour later:** steps a–c again, with **4 runs**, all 200.
5. **Record G2:** time, run ids, the `m86_worker_check` output. Main reads it and records G2 in `CONFIGURATION.md`.

**Undo:** Vercel → Schedules → `deletion-retry` (branch staging-web) → **Disable**. It stops at once with no redeploy. The variable can stay.

**Effects, and why they are safe on staging:**
- the worker only processes **closed** test accounts;
- before 0112 is applied the Apple sweep finds nothing;
- without the Apple variables, revocation is skipped;
- alerts are fixed text with no account id.
