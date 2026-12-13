# Backups: qualification, daily automation (prepared, inactive), restore and recovery (WS2, 13 Dec)

**Status: preparation only.** Nothing here activates a schedule, starts a backup, changes a setting or touches a
database. Branch `ops/backup-daily-prep` (on #446's head `db1ab72d`); the restore rehearsal is on `prep/090-readiness`
(`supabase/tests/ops/restore_rehearsal_090.sh`).

## 1. What is true today (read from GitHub, 13 Dec)

| Fact | Evidence |
|---|---|
| The hardened workflow (#446, `75e32f99` content) is **not on `main`** | `main` = `b3640276` (28 Nov); #446 open, draft |
| #446 head `db1ab72d`: CI green | credentials ×2, web ×2, Vercel comments: success |
| Last **live** backup: **20 Nov**, run 44820813184, on `main`, environment `live-backup` approved by Paul | log: `Backing up: live (project lgujfbwunokobjxlvpuf)`, `RESTORE VERIFIED` |
| Live attempts around it | 44815121254 (20 Nov): failed, `The LIVE_DB_URL secret is not set`; 44821085016: rejected by Paul at the environment gate. No live run since 20 Nov |
| Staging backups | the push rehearsal on `db-backup-staging` (30 Nov, success); kept staging backups by hand (4 Dec; 9 Dec for the 0.8.0 preflight) |
| `db-backup-staging` carries the **old** workflow | 4 files differ from #446: `db-backup.yml` (`3314da82` vs `75e32f99`), `backup-target.py`, `backup-restore-precheck.py`, `live-ca-check.sh`. The CA certificate and the three SQL files are the same |
| **`db-backup-staging` is not protected** | rulesets: "Protect main" (main), "Protect staging and releases" (int, staging-web, build/080-c9). `db-backup-staging`: `protected: false` |
| Environment secrets and branch rules | **not readable** from here (GitHub API answers 403 for environments). Paul checks them (§3) |

## 2. #446 qualification

- **CI** on `db1ab72d`: green.
- **Local, on this branch** (#446 + the daily gate and alert below):
  - `backup-tls.py`: PASS (5 new checks: KEEP_STAGING, SOURCE, the gate, no active schedule, the alert);
  - `backup-compare.py`: all passed;
  - `credential-environments.py`: OK (13 workflows; every credential read only inside its environment);
  - `credential-check-cases.py`: 62/62;
  - `secret-guard-cases.sh`: 23/23.
- **Controls:**
  - removing the `#` of the schedule → "no schedule is active" FAILS;
  - replacing the gate with `true` → the gate check FAILS.
- `actionlint`: only an existing informational note (SC2012) on an untouched step.

## 3. The live-backup credential

The secret was not "missing" when last used. On 20 Nov the first live run found no `LIVE_DB_URL`. After it was added to
the `live-backup` environment, run 44820813184 backed up live and verified the restore. That run needs both
`LIVE_DB_URL` and `BACKUP_PASSPHRASE`: it refuses otherwise. **Nothing since shows whether they are still there.**
Environment secrets cannot be read from here.

**Paul (2 minutes, read only):** GitHub → Settings → Environments → `live-backup`.
- Environment secrets lists `LIVE_DB_URL` and `BACKUP_PASSPHRASE`; the values are hidden.
- Deployment branches: `main` only. Required reviewer: Paul.
- Settings → Secrets → Actions (repository secrets) does **not** list `LIVE_DB_URL` or `BACKUP_PASSPHRASE`. The workflow also refuses that case.

If `LIVE_DB_URL` is missing, follow the one-time setup in the live backup doc:
1. Supabase → project `lgujfbwunokobjxlvpuf` → Connect → **Session pooler** string;
2. store it in the password manager first;
3. paste it as the environment secret.

The workflow refuses any other host, port, user or database (`backup-target.py`).

## 4. Daily encrypted backup (staging): prepared, NOT active

**What is prepared** (`db-backup.yml` on this branch):
- A `schedule` (02:23 Beirut, daily), **commented out**.
- A job gate: a scheduled run does nothing unless the repository variable `DAILY_STAGING_BACKUP` = `on`.
- A scheduled run is staging by construction (live needs a hand-started run with source `live`). It is kept encrypted with `STAGING_BACKUP_PASSPHRASE` (at least 32 characters, staging-backup environment), after the verified restore, for 30 days.
- A failed scheduled run opens or updates ONE issue, "Daily staging backup failed", with the run link. The job has `issues: write` and no secret. GitHub also emails the failure.

**Activation: two acts, both Paul's, neither done.**
1. A reviewed PR on `main` removing the `#` of the two schedule lines.
2. Settings → Secrets and variables → Actions → Variables: `DAILY_STAGING_BACKUP` = `on`.

Deactivation: set the variable to anything else, effective at the next run.

**Live is not scheduled.** A live backup stays a hand-started run on `main`, approved by Paul in `live-backup`. Daily unattended live backups would need an environment without a reviewer. That weakens the one gate in front of the live database URL, so it is **decision B-L1** for Paul, not prepared.

**Recommended live cadence:**
- weekly by hand;
- before every live migration step (register D1: under 12 hours old);
- before any live club onboarding.

## 5. Retention (proposal, decision B-R1)

| Backup | Where | Kept |
|---|---|---|
| Staging daily (when activated) | Actions artifact, encrypted | 30 days (the input default) |
| Staging before a staging migration step (B1) | Actions artifact, encrypted, `keep_staging` | 30 days, **plus a copy downloaded by Paul** until the 0.9.0 release is closed |
| Live (by hand) | Actions artifact, encrypted | `keep_days` = 90 (GitHub's maximum for this repository), **plus Paul's own offline copy** (the artifact expires) |
| Passphrases | Paul's password manager only | for as long as any backup made with them is kept |

A backup is only as good as its passphrase. Losing `BACKUP_PASSPHRASE` makes every live backup unreadable; changing it
leaves the older files readable only with the old one.

## 6. Restore (procedure) and independent verification

**Never restore over live or over staging.** A restore goes into a scratch database or a new Supabase project, and is
compared before anything is decided.

1. Download the artifact (`courtbook-<source>-<date>.tar.gpg`).
2–5. (WS9, 13 Dec) One command does steps 2–5 and refuses anything unsafe:
   `bash .github/scripts/restore-kept-backup.sh courtbook-….tar.gpg <sha256 from the Kept: line> <empty scratch database URL>`
   It checks the sha256 before decrypting, asks for the passphrase (typed, never an argument), refuses live, staging or
   any Supabase project as the target and any target that is not empty, refuses an archive missing a part, and restores
   roles, schema, data and `security.sql` in **one transaction** (a failure or an interruption leaves the target as it
   was). Proven locally: `.github/tests/backup-recovery-gaps.sh` (11 of 11: truncated, altered, wrong key, repeated,
   wrong target, failing part-way, interrupted, missing part, passphrase never printed).
   The manual equivalent, if the script cannot be used: check the sha256; `gpg -d -o backup.tar courtbook-….tar.gpg`
   (passphrase typed); `tar -xf backup.tar`; then the workflow's own command, all four files in one transaction:
   `psql <scratch URL> --single-transaction -v ON_ERROR_STOP=1 -f roles.sql -f schema.sql -c 'SET session_replication_role = replica' -f data.sql -c 'SET session_replication_role = origin' -f security.sql`.
6. Compare with `counts.txt` (the source's counts at backup time). Then run an **independent** check: the per-table count and all-rows hash census (as in the rehearsal below) and the effective-privilege comparison.

**Rehearsed** (`supabase/tests/ops/restore_rehearsal_090.sh`, local). The source is the full 0.9.0 stage with the synthetic clubs: 2,136 bookings, 1,120 ledger rows. The backup is encrypted AES-256 with gpg, decrypted and restored. The verification shares no code with the workflow's comparator. **PASS:**

| Check | Result |
|---|---|
| V1 decrypted file byte for byte the dump | ok |
| V2 every table: row count and hash of all rows | 89 tables in auth, public and storage; 7,197 rows: identical |
| V3a structure identical | ok |
| V3b effective privileges identical | ok |
| V4 settings identical | ok |
| V5 the restored copy still enforces | ledger refuses an edit; a player cannot read the ledger |

**Controls:** one ledger row removed → V2 FAILS; one function granted to clients → V3b FAILS. Both are proven applied.

**Finding F-B1 (method, not data).** After `pg_dump`/`pg_restore`, 9 tables whose ACL was exactly the owner's default come back with a NULL ACL: the same rights, different text. The attest schema fingerprint compares raw ACL text, so it differs on a restored copy; effective rights are identical (V3b). Consequences:
- compare restored copies by effective privileges, never by the attest fingerprint;
- the attest fingerprint stays valid for databases built by migrations (B2 and B6 compare staging, which was never restored).

## 7. The staging backup branch

**F-B2 (security).** `db-backup-staging` is not protected. A push to it runs that branch's own copy of the workflow in the
`staging-backup` environment, which holds `STAGING_DB_URL` and `STAGING_BACKUP_PASSPHRASE`. Anyone who can push could
change that copy.

**Proposal for Paul's settings** (none applied):
- add `refs/heads/db-backup-staging` to the ruleset "Protect staging and releases": deletion and non-fast-forward, and add "require a pull request";
- give `staging-backup` a required reviewer, or limit it to `main` once the daily run exists on `main` (the push rehearsal would then end).

**Bringing it to the hardened workflow (after #446 is merged on `main`):**
- the 4 files above, taken from `main`, in one reviewed PR into `db-backup-staging`;
- the merge is a push, so it starts the staging rehearsal (reads staging, keeps nothing);
- expected: `RESTORE VERIFIED`, and "Rehearsal: … nothing kept".

## 8. Recovery decisions (who does what)

| Situation | Action | Who |
|---|---|---|
| Scheduled backup failed (issue opened) | Read the log. Re-run by hand (staging, `keep_staging`). Two consecutive failures: stop staging migrations until a kept backup exists | Paul |
| A staging migration step went wrong | Forward fix (PROMOTION-SEQUENCE-090.md §5). The pre-step backup is restored to a **scratch** project to recover values; never over staging | Main proposes, Paul authorizes |
| Live data loss suspected | Freeze writes (club desk off, app maintenance) first. Restore the newest live backup into a **new** project; compare; decide row by row. Never restore over live | Paul |
| Passphrase lost | Backups made with it are unreadable. Make a new passphrase, then a new backup immediately | Paul |
