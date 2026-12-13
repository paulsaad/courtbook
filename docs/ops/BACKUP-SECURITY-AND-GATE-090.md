# Backup security (WS8) and the pre-pilot backup gate (WS9) — 13 Dec night, Main

Nothing here was run against live or staging, no setting was changed, no schedule activated, no credential touched.

## WS8 — what protects the backup credentials

### Measured (GitHub API, read only)

| Fact | Value |
|---|---|
| Repository visibility | **public** (forking allowed) |
| Rulesets | "Protect main" (`main`: no deletion, no force push, pull request required, status checks required, **no bypass**); "Protect staging and releases" (`int/pilot-26nov-staging`, `staging-web`, `build/080-c9`: no deletion, no force push only — **direct pushes allowed**) |
| `db-backup-staging` | **unprotected** (no ruleset, no branch protection) — finding F-B2 |
| Environment settings (`staging-backup`, `live-backup`, `staging-db`) | **not readable from here** (the environments API answers 403 to this session). Must be read by Paul (below). |
| Kept artifacts | two encrypted staging backups (`courtbook-staging-20261204-1526`, `courtbook-staging-20261209-0949`); no live backup artifact remains |

### Findings

- **F-B3 — public repository: kept backups are downloadable by any signed-in GitHub user.** Their only protection is
  the passphrase (AES256, ≥ 32 characters enforced for staging; live's passphrase length is not checked by the
  workflow). Acceptable for staging with a strong passphrase; for **live** it means a live database copy is public
  ciphertext for its retention (default 30 days). Options for Paul: keep (strong passphrase, short retention), or keep
  live backups outside GitHub artifacts. Logs are public too: secrets are masked; schema object names and row counts
  appear.
- **F-B4 — which branches can reach the staging backup secrets is decided by the `staging-backup` environment's
  deployment-branch policy, which nobody has read.** The workflow runs on `push` to `db-backup-staging`, and any
  branch can carry a modified copy of the workflow that names `staging-backup`. If that environment allows all
  branches and has no required reviewer, anyone who can push a branch (Paul, and every Claude session's GitHub App)
  can print `STAGING_DB_URL`. Not exploited, not tested against GitHub (that would itself be the exfiltration).
- **F-B5 (fixed on #453, `8a1f72b0`)** — the backup job had no `permissions:` key, so its token got the repository
  default. Now `permissions: { contents: read }` at the top; the alert job keeps `issues: write`. Checked by
  `backup-tls.py` (89 checks).
- Reviewed and fine: secrets reach only the steps that use them; the connection string and password are masked;
  the passphrase goes to gpg on standard input; nothing unencrypted is uploaded; plaintext on the runner is removed in
  an `if: always()` step; third-party action `supabase/setup-cli` pinned by commit; checkout/upload-artifact are
  GitHub's own (tag-pinned); the failure alert opens or comments **one** issue ("Daily staging backup failed"), with no
  secret; a scheduled run does nothing unless `vars.DAILY_STAGING_BACKUP == 'on'`; live only by hand on `main`.

### Required configuration (click by click; Paul, when he decides — nothing changed tonight)

1. **Read first** (Settings → Environments): for each of `staging-backup`, `live-backup`, `staging-db` note
   *Required reviewers*, *Deployment branches and tags*, and the secret names (not values). Send the three screenshots.
2. `staging-backup` → *Deployment branches and tags* → **Selected branches and tags** → add `main` and
   `db-backup-staging` → Save. *Required reviewers*: add yourself (a scheduled run needs no reviewer only if you decide so:
   with a reviewer, each daily run waits for your approval — choose before activating the schedule).
3. `live-backup` → *Deployment branches*: **Selected** → `main` only; *Required reviewers*: you; *Prevent self-review*: off
   (you are the only reviewer).
4. `staging-db` → *Deployment branches*: **Selected** → `int/pilot-26nov-staging` (and, on promotion day, the
   reviewed promotion branch only); *Required reviewers*: you.
5. Settings → Rules → Rulesets → **New branch ruleset** "Protect backup branch": Enforcement **Active**; Target
   branches → Add target → Include by pattern `db-backup-staging`; rules: **Restrict deletions**, **Block force pushes**,
   **Restrict updates** (only bypass actors may push); Bypass list → **Repository admin** (you). Save. Effect: no session
   can push to it; you merge into it yourself.
6. Optional, same pattern for `int/pilot-26nov-staging`: add **Restrict updates** with Repository admin bypass to the
   existing "Protect staging and releases" ruleset. Effect: staging-applying code changes only through you. (Today any
   session can push there directly.)
7. Settings → Actions → General → *Workflow permissions* → **Read repository contents and packages permissions**
   (if not already). Save.

Expected after 2–5: a workflow on any other branch that names `staging-backup` or `live-backup` fails with "Branch …
is not allowed to deploy to …" before any secret is read.

## WS9 — mandatory pre-pilot backup gate

| # | Gate | State | Evidence / what closes it |
|---|---|---|---|
| B1 | Secrets in the right place: `LIVE_DB_URL` and `BACKUP_PASSPHRASE` in `live-backup` only | **unknown**: last seen 20 Nov (run 44820813184 used them); run 44815121254 failed "LIVE_DB_URL secret is not set" | WS8 step 1 screenshot |
| B2 | Correct database | built in: the target check (`backup-target.py`) refuses anything but the project's Session pooler; TLS verify-full against the pinned CA | `backup-tls.py` |
| B3 | Fresh authorized production backup | **missing**: last live backup 20 Nov; no live artifact remains | a hand-started, approved `db-backup` run on `main`, source live, immediately before the pilot's first live migration |
| B4 | Encrypted storage | yes (AES256, gpg); F-B3 (public artifact) for Paul to accept or move | — |
| B5 | Independent integrity verification | the run restores and compares every count, hash, permission and fingerprint before keeping; afterwards `restore-kept-backup.sh` + census on a scratch database | `backup-recovery-gaps.sh` 11/11; `restore_rehearsal_090.sh` V1–V5 |
| B6 | Isolated restore | refuses live, staging, any Supabase project, any non-empty target | R6, R7 |
| B7 | Retention | `keep_days` input (default 30); download a copy to your own storage | Paul |
| B8 | RPO | without the schedule: since the last hand-started backup (today: 23 days for live). With the daily schedule: ≤ 24 h staging; **live is never scheduled** — RPO live = the interval Paul runs it | Paul decides the cadence for the pilot (proposal: before every live migration step and weekly) |
| B9 | RTO | measured locally: restore of 2,136 bookings + ledger in seconds; a hosted restore into a new project: ~30–60 min including project creation and comparison (estimate, not measured) | — |
| B10 | Failure notification | daily staging failure → one issue (deduplicated); live runs are hand-started (you see the result) | `backup-tls.py` |
| B11 | Ownership | Paul starts, approves and keeps; Main prepares and reviews | — |

**What a backup contains (and does not):**

| Covered | Not covered (must be recreated by hand or from the repository) |
|---|---|
| public tables (schema + data), functions, triggers, RLS policies, grants (`security.sql`, exact), extensions declared in the schema dump | **stored files** (Supabase Storage objects: only their `storage.objects` rows are in the dump; photo uploads are paused today) |
| `auth` data (accounts, identities, sessions) | Auth **configuration** (providers, SMTP, URL settings, JWT settings), API keys |
| `storage` metadata rows | Edge Functions (in the repository) and their secrets |
| roles (`roles.sql`) | Vercel / EAS / GitHub settings and secrets, the deletion-retry schedule (`vercel.json`, in the repository) |
| | `pg_cron` jobs: none used (schedules are Vercel's) — verified by grep: no `cron.schedule` in any migration |

Recovery instructions: `BACKUP-OPERATIONS-090.md` §6 (now one command, `restore-kept-backup.sh`).
