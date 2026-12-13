# Backups: final readiness after the three environment screenshots (13 Dec, Main)

**Nothing here has been changed or run.** No setting, credential, schedule or backup. Each numbered step is a
separate act for Paul. This document supersedes the "read only" part of `BACKUP-FINAL-VERIFICATION-090.md`; the
screenshots are in hand and are not requested again.

## 1. What the screenshots show, read against the workflows

| Environment | Seen (Paul, 13 Dec) | Against the workflow | Verdict |
|---|---|---|---|
| `live-backup` | reviewer `paulsaad`; prevent self-review OFF; admin bypass OFF; branches `main` only; secret `BACKUP_PASSPHRASE` only | `db-backup.yml` reads `secrets.LIVE_DB_URL` and `secrets.BACKUP_PASSPHRASE` from this environment, only for a hand-started run with source `live` | **Correct, including the missing `LIVE_DB_URL`.** It was deleted **on purpose** on 22 Nov (B9 investigation, step R4) after the live password was reset (R3). The rule then adopted (R8, merged to `main` as `e83b527`): **`LIVE_DB_URL` exists only for a backup session — added just before, deleted the same day.** Nothing needs to be created now |
| `staging-backup` | reviewer `paulsaad`; self-review OFF; admin bypass OFF; **three** allowed branches incl. `main` and `db-backup-staging`; secrets `STAGING_BACKUP_PASSPHRASE`, `STAGING_DB_URL` | runs on `push` to `db-backup-staging`, by hand (source staging) on `main`, and (when activated) on the schedule, which GitHub runs **only from `main`** | Two corrections: (a) the **third branch** must go (only `main` and `db-backup-staging` need it); (b) **a required reviewer makes an unattended daily backup impossible**: each scheduled run would wait for approval. Decide before activating (§3) |
| `staging-db` | admin bypass OFF; three allowed branches; all five expected secret names | `staging-db.yml`, `credential-check.yml` and `mobile-android-e2e.yml` name `staging-db` | Keep the reviewer. Narrow the branches to `int/pilot-26nov-staging` plus, on promotion day only, nothing else (the promotion is merged into int first) |

**One field that the three screenshots could not show, and that matters:** the **repository-level** secrets (Settings →
Secrets and variables → Actions → *Repository secrets*). On 22 Nov they included `STAGING_DB_URL`,
`STAGING_SERVICE_ROLE_KEY`, `STAGING_ANON_KEY`, `STAGING_SUPABASE_URL`, `STAGING_TESTER_PASSWORD`, `EXPO_TOKEN`,
`SENTRY_*`. A repository secret is given to **any workflow on any branch** that names it, with or without an environment.
So an environment branch rule protects only the copies held in environments. If `STAGING_DB_URL` and
`STAGING_SERVICE_ROLE_KEY` are still repository secrets, a modified workflow pushed to any branch (by Paul, or by any
session acting through Paul's GitHub access) can read them. One more screenshot, **names only**: step 0 below.

**Production migrations.** `live-db.yml` names an environment `live-db`. It is **not** among the three environments,
and the workflow is **not on `main`** (never run). GitHub creates an unprotected environment automatically the first time
a job names it. That would hold no secret (so the job would stop at "LIVE_DB_URL is not set"), but it must exist **with
protection before** the workflow reaches `main`: step 6.

## 2. Steps (each separate; none authorized by this document)

0. **Read (one screenshot, names only):** Settings → Secrets and variables → Actions → *Repository secrets*.
   Expected for the target state: no `*_DB_URL`, no `*SERVICE_ROLE*`, no live name. If `STAGING_DB_URL` or
   `STAGING_SERVICE_ROLE_KEY` is listed there, send it to me before step 7.
1. **Protect the backup branch.** Settings → Rules → Rulesets → New ruleset → New branch ruleset.
   - Name `Protect backup branch`; Enforcement **Active**.
   - Target branches → Add target → Include by pattern → `db-backup-staging`.
   - Rules: tick **Restrict updates**, **Restrict deletions**, **Block force pushes**.
   - Bypass list → Add bypass → **Repository admin** → Create.

   You will see it under Rulesets as Active. Effect: only you can push to the branch; no session can.
2. **Restrict force pushes and deletion everywhere that matters.** Open the existing ruleset "Protect staging and
   releases" (it already covers `int/pilot-26nov-staging`, `staging-web`, `build/080-c9`: no deletion, no force push).
   Add **Restrict updates**, Bypass = Repository admin → Save changes. Effect: code that applies staging migrations
   or deploys staging reaches those branches only through you (today any session can push directly). "Protect main"
   already blocks deletion, force pushes and direct pushes, with no bypass: leave it.
3. **Protect the sensitive workflow files.** GitHub Free has no per-file push rule, so the protection is that
   **secrets follow branches, not files**:
   - every secret lives in an environment, never at repository level (step 7);
   - every environment allows only protected branches (steps 4–6);
   - those branches accept changes only through you (steps 1, 2).

   A workflow edited on any other branch then reaches no secret. Optional, for review visibility only (it enforces
   nothing on a one-person repository): a `CODEOWNERS` line `/.github/ @paulsaad`.
4. **`staging-backup` branches.** Settings → Environments → `staging-backup` → Deployment branches and tags → remove
   the third rule (keep exactly `main` and `db-backup-staging`) → Save protection rules.
5. **`staging-db` branches.** Same page for `staging-db`: keep exactly `int/pilot-26nov-staging` → Save. Keep
   Required reviewers = you.
6. **Create `live-db` before the production workflow reaches `main`.** Environments → New environment → `live-db`
   → Required reviewers: you (Prevent self-review off: you are the only reviewer) → Deployment branches: Selected →
   `main` → **no secrets** → Save. `LIVE_DB_URL` is added only for a rollout session and deleted the same day (as
   `live-backup`).
7. **Only if step 0 showed repository-level staging credentials:** make sure each is also present in the environment
   that uses it (screenshots show `staging-db` has the five and `staging-backup` has its two). Then delete the
   repository-level copies, one at a time, starting with `STAGING_DB_URL` and `STAGING_SERVICE_ROLE_KEY`. After each, I
   check that every workflow that uses it names an environment that holds it (static check, no run). `web-layout.yml`
   uses `STAGING_ANON_KEY` and `STAGING_SUPABASE_URL` **without** an environment. Both are public client values; they
   may stay at repository level.
8. **Workflow token default.** Settings → Actions → General → Workflow permissions → *Read repository contents and
   packages permissions* → Save (the backup job already asks for read only itself).

## 3. Unattended staging backups (decision for Paul)

A scheduled run cannot be approved by anyone in the middle of the night. Two safe configurations:

| | A (recommended) | B |
|---|---|---|
| `staging-backup` reviewer | **none** | you |
| Who can reach `STAGING_DB_URL` | only workflows on `main` and `db-backup-staging`, both changeable only by you (steps 1, 4) | the same, plus your approval per run |
| Daily schedule | runs unattended; a failure opens one issue | each run waits for you; unapproved runs expire |
| Risk | staging holds synthetic and test data only (no real customer; the fixtures are removed) | none extra, but the backup is no longer unattended |

**Recommendation A**, after steps 1 and 4: the branch rule plus ruleset is the protection, and the reviewer adds nothing
for a staging copy. Activation stays two separate acts of yours: (1) a reviewed PR on `main` that uncomments the schedule
in `db-backup.yml` (#453); (2) the repository variable `DAILY_STAGING_BACKUP=on`. **Live is never scheduled** and keeps its
reviewer (manual approval preserved for every production operation: `live-backup`, `live-db`).

## 4. Authorized backups and their verification

**Staging (when authorized):** Actions → *Database backup (verified)* → Run workflow → branch `main` → source `staging`
→ keep_staging ✓ → keep_days 7 → Run → approve (if B). Expected on the run page:
- `RESTORE VERIFIED: every row count, data hash …, security setting and schema fingerprint matches`;
- `Kept: courtbook-staging-<date>.tar.gpg  sha256 …`.

**Live (before the pilot; when authorized):**
1. Supabase → **live** project → Connect → Session pooler → copy. Put in the live database password: reset it first
   (Project Settings → Database → Reset database password) if it is not in your password manager. The website and
   apps use API keys, which do not change.
2. GitHub → Environments → `live-backup` → Add secret `LIVE_DB_URL` = that string.
3. Actions → *Database backup (verified)* → Run workflow → branch `main` → source **live** → **keep_days 1** → Run →
   **Review deployments** → approve.
4. Expected:
   - `target: the live project's Session pooler` (refuses anything else);
   - `RESTORE VERIFIED …`;
   - a row-count table, where game, booking and club counts should look right to you;
   - `Kept: courtbook-live-<date>.tar.gpg  sha256 <S>`.
5. Download the artifact; keep two copies (your PC, your Google Drive). On each: `sha256sum` (Windows:
   `certutil -hashfile <file> SHA256`) must equal `<S>`. Open one with
   `gpg --decrypt --output - <file> > NUL` (decrypted output discarded). gpg must report AES256 and no error.
6. Delete the artifact from the run (the rule R8: the public repository keeps no live copy once two verified local
   copies exist). Delete `LIVE_DB_URL` from `live-backup` the same day.
7. Tell me the run id and `<S>`; I record them. A live migration step requires a verified backup under 12 hours old,
   named by run id and sha256 (`live-db.yml` guard).

**Restoration test (independent of the workflow's own check):**
`bash .github/scripts/restore-kept-backup.sh <file> <sha256> <empty scratch database URL>`, then the census.
Rehearsed locally (`restore_rehearsal_090.sh` V1–V5; `backup-recovery-gaps.sh` 11/11). It refuses live, staging, any
Supabase project and any non-empty target. A restore into a **new hosted** project has never been rehearsed: the Free plan
allows two projects, both in use. Stated, not hidden.

## 5. Is an encrypted backup in a public GitHub repository acceptable?

| Criterion | Public repo artifact (today) | Private repo artifact | Private object storage (e.g. Cloudflare R2, Backblaze B2) | Paul's own two copies (PC + Google Drive) |
|---|---|---|---|---|
| Who can download the ciphertext | any signed-in GitHub user, for the retention period | collaborators only | holders of the bucket credential | Paul |
| Encryption | gpg symmetric AES-256, passphrase-derived key (iterated, salted S2K) | same | same (plus provider-side at rest) | same |
| What protects the data | the passphrase alone, **permanently**: a copied ciphertext can be attacked offline forever ("harvest now, crack later") | access control + passphrase | access control + passphrase | access control + passphrase |
| Passphrase requirement | strong is mandatory: 6+ random words (~77 bits) or 32+ random characters. Staging ≥ 32 is enforced by the workflow; **live length is not checked** (proposal: same check) | strong is advisable | strong is advisable | strong is advisable |
| Approval gate (required reviewers) | **works** (public repos on GitHub Free) | **lost on GitHub Free** (environments with reviewers need a paid plan for private repos) | n/a | n/a |
| Credential separation | no extra credential | none | **one more secret** (bucket write key) to store and protect | none |
| GitHub unavailable | no access to artifacts | same | available | available |
| Cost | free | free (Actions minutes limited) | free at this size (KB–MB) | free |
| Simplicity | already built and verified | a repository change that loses the gate | new setup and a new secret | already practiced (backup #12, 22 Nov) |

**Recommendation (simplest defensible):**
- keep the verified workflow on the public repository;
- **live**: `keep_days 1`, two verified local copies, then delete the artifact the same day (R8). The window of public
  ciphertext is hours, not 30 days;
- add the ≥ 32-character check for `BACKUP_PASSPHRASE`, as for staging (a one-line workflow change, proposed on #453
  when authorized);
- **staging**: keep encrypted artifacts 7 days (synthetic data; strong passphrase enforced);
- no object storage now. Revisit when real customer volume grows, or if the repository ever becomes private, which
  removes the approval gate on Free.

Private repository storage is **not** recommended: on GitHub Free it removes the approval gate that protects live.

**Pre-pilot gate (unchanged):** a fresh, verified, approved live backup (none since 20 Nov), under 12 hours old before the
first live migration step.
