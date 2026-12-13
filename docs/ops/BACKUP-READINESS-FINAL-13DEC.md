# Backups: final readiness after the three environment screenshots (13 Dec, Main; revised 13 Dec afternoon)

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

0. **Read (one screenshot, names only):** exact instructions in `REPO-SECRETS-SCREENSHOT-090.md` (separate document).
   Expected for the target state: no `*_DB_URL`, no `*SERVICE_ROLE*`, no live name. If `STAGING_DB_URL` or
   `STAGING_SERVICE_ROLE_KEY` is listed there, send it to me before step 7.
1. **Protect the backup branch.** Settings → Rules → Rulesets → New ruleset → New branch ruleset.
   - Name `Protect backup branch`; Enforcement **Active**.
   - Target branches → Add target → Include by pattern → `db-backup-staging`.
   - Rules: tick **Restrict updates**, **Restrict deletions**, **Block force pushes**.
   - Bypass list → Add bypass → **Repository admin** → Create.

   You will see it under Rulesets as Active. Effect: only you can push to the branch; no session can.
2. **Restrict force pushes and deletion everywhere that matters.** The existing ruleset "Protect staging and releases"
   (read 13 Dec through the API: targets `int/pilot-26nov-staging`, `staging-web`, `build/080-c9`; rules *deletion* and
   *non_fast_forward*; **no bypass**) already blocks deletion and force pushes. **Correction to the earlier proposal:** do
   **not** add *Restrict updates* with *Repository admin* as bypass. Sessions act through your GitHub access, which is a
   repository admin (`paulsaad`, `admin: true`, read 13 Dec), so an admin bypass lets every session through and adds
   nothing. Without a bypass, *Restrict updates* blocks merges into int as well. Keep the ruleset as it is. "Protect main"
   (deletion, force push, pull request, required checks, no bypass) stays as it is.
3. **Protect the sensitive workflow files.** GitHub Free has no per-file push rule, so the protection is that
   **secrets follow branches, not files**:
   - every secret lives in an environment, never at repository level (step 7);
   - every environment allows only protected branches (steps 4–6);
   - those branches change only through a pull request with green checks (`main`), not at all (`db-backup-staging`,
     step 1), or without force push or deletion (int, step 2).

   A workflow edited on any other branch then reaches no secret. What this does **not** stop: a deliberate pull request
   merged through your access (§3). Optional, for review visibility only (it enforces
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

## 3. Unattended staging backups: keep the approval gate until the replacement controls are in place and shown

**Recommendation now: keep the required reviewer on `staging-backup`.** Removing it is proposed only after steps 0, 1, 4
and (if needed) 7 are done and the checks in the table below have been shown, item by item. Until then the daily staging
backup stays off (it would wait for an approval each night).

**Who the controls must stop.** (a) another GitHub user: has no write access; fork pull requests get no secrets. (b) a
session acting through your GitHub access: is `paulsaad`, a repository admin. (c) a leaked token of yours: same as (b).
Every GitHub control below is something `paulsaad` can satisfy or change, so for (b) and (c) none of them is a hard wall;
the walls are the session proxy, the short life of the live secret, and the rules sessions follow.

| Control | Holds against (a) | Holds against (b)/(c) | Shown how (13 Dec) | Limitation |
|---|---|---|---|---|
| Required reviewer on the environment (today) | yes | **not by itself**: the reviewer is `paulsaad`, self-review is allowed, so an approval through your access is possible in principle | screenshots 13 Dec | sessions never approve (standing rule); the approval endpoint was **not** tested and will not be |
| Session proxy refuses the environment, secret and variable settings | n/a | **yes for sessions** (not for a leaked token used elsewhere) | `GET …/environments/staging-backup` → *"Access to this GitHub API path is not permitted through this proxy"* (403); secrets and variables APIs 403 since 22 Nov | a proxy rule, not a repository setting; it can change |
| Environment branch rule (`main`, `db-backup-staging` only; step 4) | yes | partly: `main` needs a pull request with green checks; a session can open and, through your access, merge one | after step 4: your screenshot of the environment page | merging to `main` is possible through your access; protects against stray branches, not against a deliberate merge |
| No staging credential at repository level (step 0, 7) | yes | yes against "any branch" workflows | after step 0: your screenshot | — |
| `db-backup-staging` ruleset without bypass (step 1) | yes | yes until someone edits the ruleset (admin) | after step 1: `GET …/rulesets` lists it with `bypass: []` (I can read rulesets) | editable by an admin |
| What staging holds | — | — | fixtures removed; synthetic and test data only | the staging password still opens a database you depend on for testing |
| Live: `LIVE_DB_URL` exists only during a backup session (R8) | yes | **yes outside that session** | screenshot: `live-backup` holds `BACKUP_PASSPHRASE` only | during the session, the gate and you are the control |

**Evidence package before removal** (each a read or a screenshot; no setting changed by me): the repository-secrets
screenshot (step 0) without staging credentials; the `staging-backup` page with exactly two branches; `GET …/rulesets`
showing the `db-backup-staging` ruleset active with no bypass; a static check, on the commit that activates the schedule,
that no workflow outside `db-backup.yml` names `staging-backup`, and that `db-backup.yml` on `main` uploads only the
encrypted file.

**Then the decision (Paul):**

| | A: remove the staging reviewer (after the evidence) | B: keep it |
|---|---|---|
| Daily schedule | runs unattended; a failure opens one issue | each run waits for you; unapproved runs expire after 30 days |
| Residual risk | a merged change on `main` could misuse `STAGING_DB_URL` (synthetic data) | the same, plus your click per run |
| Live | unchanged: never scheduled, reviewer kept (`live-backup`, `live-db`) | unchanged |

Activation stays two separate acts of yours either way: (1) a reviewed PR on `main` that uncomments the schedule in
`db-backup.yml` (#453); (2) the repository variable `DAILY_STAGING_BACKUP=on`.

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

## 5. Where the encrypted backup is kept (the approval gate stays on the operational repository in every option)

The workflow, its environments and their reviewers stay in this public repository (`paulsaad/courtbook`): on GitHub
Free, required reviewers work on public repositories only, so **moving the operational workflow to a private repository
would remove the gate**. Only the **destination** of the encrypted file changes in options 2–4.

| Criterion | 1. Artifact on this public repo (today) | 2. Separate private repo, pushed by the workflow | 3. Private object storage, write-only key (e.g. Backblaze B2) | 4. Your two copies (PC + Google Drive) |
|---|---|---|---|---|
| Who can download the ciphertext | any signed-in GitHub user, for the retention period | collaborators of that repo — **and anything acting through your GitHub access**, sessions included | only a key with read rights, which lives outside GitHub (with you) | you |
| Approval gate on the run | kept | kept (the run stays here) | kept | kept (download after an approved run) |
| New credential | none | a fine-grained token with *Contents: write* on that one repo, as a `live-backup` / `staging-backup` secret | a bucket-scoped **write-only** application key as an environment secret; B2 keys can be limited to one bucket and to `writeFiles` (upload without reading) | none |
| If the workflow or its secret leaks | nothing more than today | the token can read and overwrite every kept backup | the key can add files but not read, list or delete earlier backups | n/a |
| Retention and deletion | 1–90 days, set per run; delete by hand | git history keeps every file until history is rewritten (deletion is awkward) | lifecycle rule; optional Object Lock (immutable for N days, set at bucket creation) | by hand |
| Restoration | download from the run, then `restore-kept-backup.sh` | clone/download, then the same script | download with your read key, then the same script | the same script |
| Independent verification | sha256 in the run log; you check two copies | same; git also records the file hash | sha256 in the run log; you check the downloaded file; provider checksum on upload | same |
| Cost | free | free | free at this size (first 10 GB free) | free |
| Setup | built and rehearsed | a new repo, a token, a workflow step (not built) | an account, a bucket, a key, a workflow step (not built) | practised (backup #12, 22 Nov) |
| Simplicity | highest | medium | medium | high |

**Recommendation (simplest defensible): option 1 with 4 for live, unchanged; no new destination before the pilot.**
- **live:** `keep_days 1`; two verified local copies (option 4); delete the artifact the same day (R8). Public ciphertext
  exists for hours. Add the ≥ 32-character check for `BACKUP_PASSPHRASE` (one workflow line, proposed on #453 when
  authorized).
- **staging:** encrypted artifacts 7 days (synthetic data; ≥ 32-character passphrase enforced).
- **If no public ciphertext at all is wanted, take option 3, not option 2.** A private repository is readable through the
  same GitHub access that sessions use, and its token could also overwrite or read every earlier backup; a write-only
  object-storage key keeps earlier backups out of reach of anything running in GitHub. Option 3 needs: a B2 account, a
  bucket (Object Lock on, chosen at creation), one write-only key stored as an environment secret, one workflow step —
  each a separate act for you, and a paid-plan decision only above 10 GB.

**Pre-pilot gate (unchanged):** a fresh, verified, approved live backup (none since 20 Nov), under 12 hours old before the
first live migration step.
