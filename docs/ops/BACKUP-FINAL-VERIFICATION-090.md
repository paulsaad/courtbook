# Backup environments — final verification and protection (13 Dec, Main)

Nothing here has been changed. Each step says what to open, what you should see, and what to do if you see something
else. Steps 1–3 only read. Steps 4–7 change GitHub settings and need your own decision. Step 8 is an optional live test:
it needs your authorization.

Workflow: `.github/workflows/db-backup.yml` (#453, head `fb575f55`). Its job uses environment **`live-backup`** only for
a hand-started run with source `live`. Every other run, including the schedule, uses **`staging-backup`**.
Secrets it reads:

| Environment | Secret names (values never shown) |
|---|---|
| `staging-backup` | `STAGING_DB_URL`, `STAGING_BACKUP_PASSPHRASE` |
| `live-backup` | `LIVE_DB_URL`, `BACKUP_PASSPHRASE` |
| repository variable | `DAILY_STAGING_BACKUP` (absent or not `on` = the schedule does nothing) |

## Read only (send screenshots)

1. **GitHub → courtbook → Settings → Environments → `staging-backup`.** Note:
   - *Required reviewers*;
   - *Deployment branches and tags*: "No restriction", "Protected branches only" or "Selected branches and tags" plus the list;
   - the secret **names**.

   Expected after protection: *Selected*, exactly `main` and `db-backup-staging`; the two staging names only.
   **If "No restriction":** any branch carrying a copy of the workflow can read the staging database address. Do step 4.
2. **Same page, `live-backup`.** Expected: *Selected*: `main` only; *Required reviewers*: you; names `LIVE_DB_URL` and
   `BACKUP_PASSPHRASE` only.
   **If `LIVE_DB_URL` is missing**, the pre-pilot live backup cannot run (run 44815121254 failed for that reason).
3. **Same page, `staging-db`** (the migration workflow). Expected: *Selected*: `int/pilot-26nov-staging` only;
   *Required reviewers*: you.
   **Settings → Rules → Rulesets:** expect "Protect main" and "Protect staging and releases". Today
   `db-backup-staging` has no ruleset.

## Protection (your decision; click by click)

4. `staging-backup` → *Deployment branches and tags* → **Selected branches and tags** → *Add deployment branch or tag rule*
   → `main` → Add; again for `db-backup-staging` → **Save protection rules**.
5. `live-backup` → the same, with `main` only. *Required reviewers* → add yourself → **Save**.
6. `staging-db` → the same, with `int/pilot-26nov-staging` only. *Required reviewers* → yourself → **Save**.
7. **Settings → Rules → Rulesets → New ruleset → New branch ruleset.**
   - Name: `Protect backup branch`. Enforcement: **Active**.
   - Target branches → *Add target* → *Include by pattern* → `db-backup-staging`.
   - Tick **Restrict updates**, **Restrict deletions**, **Block force pushes**.
   - Bypass list → *Add bypass* → **Repository admin**.
   - **Create.**

   After it, no session can push to that branch; you merge into it yourself.

   Then **Settings → Actions → General → Workflow permissions** → **Read repository contents and packages permissions**
   → **Save**.

## Verification after 4–7 (optional; needs your authorization)

8. On a throwaway branch `verify/env-policy`, Main adds a one-step workflow. It names
   `environment: staging-backup`, references **no secret** and runs only `echo checked`. You start it once from the
   Actions tab.
   - **Expected:** the job does not start, and the run page says *"Branch "verify/env-policy" is not allowed to deploy to
     staging-backup due to environment protection rules."*
   - **If it runs:** the policy did not take; repeat step 4.

   Then delete the branch. Nothing secret can leak, because nothing secret is named.
9. Main tries one push to `db-backup-staging` from a session. Expected: **rejected** by the ruleset (step 7). Same
   authorization.

## What stays as it is until the pilot gate

- **Schedule:** commented out, and gated by `DAILY_STAGING_BACKUP`.
- **Live backups:** only by hand, from `main`, approved by you.
- **Public repository:** kept backups are downloadable as encrypted files (F-B3). Your choice:
  - keep them, with a strong passphrase and short retention; or
  - after each live run, download the file to your own storage and delete the artifact.

**Pre-pilot gate:** see `BACKUP-SECURITY-AND-GATE-090.md` B1–B11 (B3: a fresh, approved live backup; none since 20 Nov).
