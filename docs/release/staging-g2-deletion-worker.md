# G2 on staging: the deletion-retry worker, exact procedure (4 Dec, revised for the release approval)

**Decision (Paul, 4 Dec):** G2 is verified on staging; it is not deferred to production.

**Status:** prepared only. No variable is set, no schedule is enabled, nothing is deployed. Each step is Paul's, in order, and each is its own approval. G2-0 and G2-1 come **before D1**, because a Vercel variable takes effect from the next deployment. G2-3 onwards need D1, because the route must run the candidate's code against a database at 0114 (S15 of `staging-migration-sequence.md`).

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
  - new static schedules on Preview branches start **inactive**;
  - a run goes to the **current deployment** of the branch;
  - **Run Schedule** works on an inactive schedule and does not change its state.
- **Not documented, not yet observed here:** whether a schedule's request to a Preview deployment passes Vercel Deployment Protection. G2-4 tests exactly this before anything is enabled.
- **Only one caller (gate, ChatGPT 4 Dec).** The old GitHub workflow "Deletion retries (staging)" (`deletion-retry.yml`, targeting the former `vercel.app` address) is **disabled** (state `disabled_manually`, read 4 Dec; last run 24 Nov). It stays disabled; G2 never enables it. Before G2-4, check GitHub → Actions → "Deletion retries (staging)": it shows **This workflow was disabled manually**.

## Steps
**G2-0. Before D1, read only: does the secret already exist?** (revised 4 Dec) The deletion schedule was set up on `staging-web` in November (schedule kept Disabled; Sentry monitor `deletion-retry` created), and the old GitHub caller used "the same value as Vercel's `CRON_SECRET` (Preview, branch staging-web only)". So the variable may already exist; it must not be duplicated.
- **a.** Vercel → courtbook-staging → Settings → **Environment Variables**: is there a `CRON_SECRET` scoped to **Preview**, branch **staging-web**? Read the name and scope only, never the value.
- **b.** In PowerShell: `curl.exe -s -w " %{http_code}" https://staging.matchslot.app/api/internal/deletions/retry`. On today's deployment (3d17d7a) this answers `{"error":"unauthorized"} 401` if a secret of 32+ characters is set, or `{"error":"not_configured"} 503` if not. It never runs the worker without the secret.
- **c.** Vercel → project **courtbook-staging** → **Observability** (sidebar) → **Schedules**. Set the **Environment** filter to **Preview**, then choose branch **staging-web** (corrected 4 Dec: with the filter cleared, the page shows production, where this project has no schedule, hence "No schedules found"). Expected: `deletion-retry`, **Inactive**.
  - **Enabled / Active:** stop. The worker is already running on today's site; report it before anything else.
  - **Not listed for staging-web either:** no action needed. D1 then creates it **Inactive**, because Vercel creates a new static schedule on a Preview branch inactive, and a later deployment never changes an existing schedule's state. Note it in the record.
  - **Cross-check (read only):** `m86_worker_check` (G2-3b i): its last worker run should be days old (or "no heartbeat"), not minutes, if no schedule is active.

**G2-1. Before D1, only if G2-0 found no `CRON_SECRET`.** If (a) shows one and (b) answers 401, keep it and skip to G2-2. Otherwise: Vercel → project **courtbook-staging** → Settings → **Environment Variables** → Add.
- Name `CRON_SECRET`; environment **Preview**, branch **staging-web** only.
- Value: 64 random hexadecimal characters. In PowerShell (any version):
  `$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | % { $_.ToString('x2') })`
  - Copy the output into the field: one line, no spaces.
  - **Don't paste it anywhere else,** never into chat, GitHub or a document.
- Save.

**G2-2. D1** (separate approval; staging execution plan step 12).

**G2-3. Negative check, read only, before the schedule runs.** In PowerShell:
`curl.exe -s -w " %{http_code}" https://staging.matchslot.app/api/internal/deletions/retry`
- **Expected:** `{"error":"unauthorized"} 401`. The route is live and the secret is set.
- `{"error":"not_configured"} 503`: the deployment has no secret. Stop. Redo G2-1, then a new deployment (separate approval).
- An HTML page or a 302: the protection exception for `staging.matchslot.app` is missing. Stop and report.

**G2-3b. Before the first worker run: nothing unexpected is waiting (ChatGPT, 4 Dec).** G2-4 is the first real run. The worker really processes deletions: it promotes old-app requests whose 24 hours have passed, continues closures that are due, and sweeps Apple tokens. So first, read only:
- **i.** GitHub → Actions → **Staging database** → `m86_worker_check` (from `int/pilot-26nov-staging`, approved in `staging-db`). Expected:
  - the open-records table (every status except done and cancelled) has **no rows**;
  - `needing_attention` is **0**.
  The heartbeat line may say "no heartbeat recorded yet" or show an old time.
- **ii.** Same workflow → `apple_0112_postcheck`. Expected: P8 `0 held, 0 due, 0 retried`; P7 `0 overdue`.
- **iii.** If (i) shows any row, open `https://staging.matchslot.app/admin/deletions` as an admin. Each listed account must be a test account you expect to be deleted. **If any is not, or you are not sure: stop.** Do not run G2-4; send Main the statuses and counts from (i), never names or emails.
- **iv.** Run G2-4 straight after this check, so nothing new can arrive in between. If more than an hour passes, repeat (i) and (ii).
- **Side effect to expect:** after a successful run, the heartbeat is fresh, so the staging app offers **one-step account deletion** for the next hour, as designed (R1). Once the schedule is enabled, it stays available.

**G2-4. One manual run, with the schedule still inactive (only after G2-3b).** Vercel → courtbook-staging → **Observability** → **Schedules** → Environment **Preview**, branch **staging-web** → `deletion-retry` → **Run Schedule**. Then open its history.
- **200** with counts: the scheduler reached the route with the secret. Go to G2-5.
- **401**: the request did not carry an accepted bearer, or Deployment Protection stopped it. **Stop; do not enable;** send the history entry to Main. Any remedy (for example a server-side protection bypass) is a separate decision. Nothing goes into the app.
- **500**: the body lists `problems` codes. Send them to Main.
- **503**: same as in G2-3.

**G2-5. Enable.** In the same place, open the menu next to **Run Schedule** → **Enable**. Choose plain **Enable**, not "Enable for 1 hour".

**G2-6. Verify, read only.**
- **a.** Vercel → Observability → Schedules (Preview, staging-web) → `deletion-retry` → history: the next scheduled run (minute 07, 22, 37 or 52 UTC) answered **200**.
- **b.** GitHub → Actions → **Staging database** → `m86_worker_check`, from `int/pilot-26nov-staging`, approved in `staging-db`. Expected: the last worker run is **under 1 hour** old, plus counts of open deletion records by status.
- **c.** Sentry → **Crons** → `deletion-retry`: the latest check-in is **OK**, environment staging.
- **d.** **One hour later:** steps a–c again. Four scheduled runs, all **200**.
- **e.** `apple_0112_postcheck` (read only): P7 shows `0 overdue`.

**G2-7. Record G2:**
- the time and the Vercel run times;
- the `m86_worker_check` output;
- the Sentry check-in.

Main records G2 in `CONFIGURATION.md`.

**Undo:** Vercel → Observability → Schedules (Preview, staging-web) → `deletion-retry` → **Disable**. It stops at once with no redeploy. The variable can stay.

**Effects, and why they are safe on staging:**
- the worker only processes **closed** test accounts;
- the Apple sweep finds nothing while no token is stored (capture stays off);
- without the Apple variables, revocation is skipped;
- alerts are fixed text with no account id.
