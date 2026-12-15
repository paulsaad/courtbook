# 0.9.0 on staging: execution instructions (Main, 15 Dec)

> **Revision 2 (15 Dec, review of revision 1).** The freeze waits for the successor pair that adds the stage attestation (`docs/release/STAGE-ATTESTATION-090.md` in that pair). Until it exists and is reviewed, every hash below that names #494/#495 (`936bf538`, `5ed3368a`) is replaced by the successor's. Steps 5 and 7 follow the shared stage-attestation contract (version 3, the review's decisions of 15 Dec: 24 h, Main's record fields and artifact name, the digest over names and recorded commits). Runs are named by **run ID**, the number in the run's address (`…/actions/runs/<run ID>`), wherever a guard reads them. The **run number** (`#N` in the run list) is never used by a guard.

**Nothing in this document is authorized or has been run.** Each step marked **AUTH** needs Paul's own separate "yes" in chat, or his own click in GitHub. A yes to one step is never a yes to the next. Payments, push notifications, photo uploads and anything on production (live database, live website, store apps) are **outside** this sequence.

## The approved baseline (independent review, 15 Dec)

| | Commit | Tree |
|---|---|---|
| Drafts #494 | `936bf5384857c638114e8614ae03d8ba6e96258f` | `96204adcaff43f29bb7fc83349d2c46bcb1765db` |
| Numbered #495 (the release commit) | `5ed3368a3ea02c21ae12c381eb13ea61746206da` | `8f9c86e1e89dd8843c672b662b6b0f4851b8d4fe` |

| Constant | Value |
|---|---|
| Aux release contract commit | `8ecb13091bfb8ee4250a2c0c3a4597f343437876` |
| Staging project ref | `pwznauyioqykdwodwpvx` |
| Staging Session pooler | `aws-0-eu-central-1.pooler.supabase.com:5432` |
| Reviewed Supabase CA (SHA-256) | `807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa` |
| Backup implementation digest | `f09b80fdab407715832b14a1a65ad62cd04e089a5f5a3e9c60c0b07e01b5d154` |
| Schema fingerprint (local build) | `ae0d9b0491245be5e59a8613edd449c6` |
| Native fingerprints | staging `8bc51445fe839a8fd6442c7787a03dbb27db6462`, pilot `76f56534835646eca7f6b8658f8260a99fa7c37a` |

**Starting state:**
- Integration branch `int/pilot-26nov-staging` is at `e7209cba`. It is an ancestor of `5ed3368a`, so the freeze is a fast-forward.
- The staging database is at 0135.
- `staging-web` (the staging website) is at `62c3fefb`.
- Installed apps are 0.8.0.

**How Paul runs a workflow** (used in steps 2, 3, 4 and 6). The setting `Branch: int/pilot-26nov-staging` holds for every run in this document.
1. GitHub → `paulsaad/courtbook` → **Actions** → the workflow named in the step → **Run workflow**.
2. Choose **Branch: `int/pilot-26nov-staging`** and fill in the fields exactly as the step shows. Leave every other field empty.
3. Click **Run workflow**.
4. Open the run. It waits at **Review deployments**: tick the environment the step names, then click **Approve and deploy**. Only Paul approves.
5. Wait for the green tick, open the job, and check the lines the step lists.

## Step 0: owner checks before the freeze (Paul, read only, ~15 min)

Do O1, O2 and O3 of `OWNER-READONLY-CHECKS-090.md` and send the screenshots. Main answers one line per item.

These three must be true. **Stop if any is not:**
- **Environments `staging-db` and `staging-backup`:**
  - required reviewer is only `paulsaad`;
  - "allow administrators to bypass" is off;
  - the **deployment branches** rule admits `int/pilot-26nov-staging`.

  Both workflows must run from that branch. The backup's proof is tied to the commit it runs from, so it must run from the release commit, not from an old ops branch.
- **Vercel `courtbook-staging`:** the switches are off.
  - `PUSH_ENABLED` is absent or not `1`.
  - `EXPO_ACCESS_TOKEN` and `SUPABASE_PUSH_SENDER_JWT` are absent.
  - `NEXT_PUBLIC_PHOTO_UPLOADS` is absent or not `on`.
  - `NATIVE_PAYMENTS` is absent or not `1`.
  - `NEXT_PUBLIC_DESK_LEGACY_BOOKING` and `NEXT_PUBLIC_UNQUOTED_BOOKING` are absent or not `1`.
- **Repository secrets:** none holds a database URL or key; those live only in environments.

If the branch rule does not admit the integration branch, adding it is a settings change that Paul decides and makes himself. Main never changes environments.

## Step 1: freeze and integration (AUTH 1)

**Paul says:** `freeze 5ed3368a3ea02c21ae12c381eb13ea61746206da`

Main then does exactly this, and nothing else:
1. **Check before.**
   - `int/pilot-26nov-staging` on GitHub is still `e7209cba`.
   - `e7209cba` is an ancestor of `5ed3368a`.
   - `5ed3368a^{tree}` = `8f9c86e1…` and `936bf538^{tree}` = `96204adc…`.
2. **Fast-forward the branch to the release commit.** No merge commit, no rebase, so both reviewed commits keep their exact identities:
   `git push origin 5ed3368a3ea02c21ae12c381eb13ea61746206da:refs/heads/int/pilot-26nov-staging`
   The ruleset refuses anything that is not a fast-forward.
3. **Tag the frozen commit** `rel/0.9.0-staging-frozen` → `5ed3368a`, so the freeze has one name that never moves.
4. **Check after.**
   - The branch head is `5ed3368a` and its tree is `8f9c86e1`.
   - `post-freeze-check.sh 936bf538 5ed3368a`: PASS, 16 paths, all from the promotion.
   - `CONTRACT_REF=8ecb1309 release-verify.sh 5ed3368a numbered --integrated`: PASS.
   - CI on the branch: the same results as #495, all green.

**What Paul sees afterwards:**
- #494 shows as merged.
- Vercel shows "Canceled by Ignored Build Step" for both projects, because the commit subject starts `[no-deploy]`. **Nothing is deployed by the freeze.**

**Stop if:** the branch moved since `e7209cba`, the push is refused, or any check fails. Then nothing more happens until Main reports.

## Step 2: staging endpoint and TLS, read only (AUTH 2: Paul runs it)

**Run:** workflow **Staging database**, `action` = `check`. Environment: `staging-db`.

**Check these lines, in this order.** Under the job, the first three steps must be green before any connection:
1. **"Refuse anything but staging"**:
   - `Target project ref: pwznauyioqykdwodwpvx`
   - `Target host: aws-0-eu-central-1.pooler.supabase.com`
   - `Target: staging Session pooler (project pwznauyioqykdwodwpvx, aws-0-eu-central-1.pooler.supabase.com:5432, certificate and host name verified)`
2. **"Reviewed Supabase CA certificate"**: `CA certificate: … CN=Supabase Root 2021 CA; SHA-256 807025ad…`
3. **"Connect (read only)"**:
   - `TLS (verify-full): SSL connection (protocol: TLSv1.3` (or TLSv1.2)
   - `connected as postgres to postgres`
   - `staging marker present: t`
4. **"Migrations on this branch not yet applied"** lists exactly 0136 … 0149, the 14 files of the manifest, and nothing else.
5. **"Report"**: `migrations applied: 127 0001_… … 0135_push_token_possession.sql` (127 recorded at stage 0135: 0001–0135, the retired numbers have no file).
6. **"Stage attestation"**: `STAGE ATTESTATION: staging=0135 contiguous=yes applied=127 …`.

**If step 1 is red with "STAGING_DB_URL is not the staging project's Session pooler endpoint (…)".** The secret in the `staging-db` environment is not the exact Session pooler string. Fix the secret, never the workflow:
1. Supabase → staging project → **Connect** → **Session pooler** → copy the URI.
2. Put in the password from the password manager. Do not add any parameter; `?sslmode=verify-full` is the only one allowed.
3. GitHub → Settings → Environments → `staging-db` → `STAGING_DB_URL` → **Update**. This is the same string the `staging-backup` environment already uses successfully.
4. Never paste it into chat. Run `check` again.

**Any other red line:** stop and report it.

**Then, still read only:**
- `action` = `device_fixtures_check`. It must show `fixture state: none` (`fixture rows now (accounts clubs bookings games): 0 0 0 0`). 0136's preflight stops if a 0.8.0 fixture account or club exists.
  - If one exists, removing it is **AUTH 2b**: `action` = `device_fixtures_remove`, `authorize` = `remove device fixtures on staging`. This writes to the database, so it needs its own yes.
- `action` = `m86_worker_check` with `worker_expected` = `active`. This records the deletion worker's state, which step 6 needs.
  - If it says the worker is disabled, note it; step 6 then uses `disabled`. This is an observation, not a change.

## Step 3: verified, encrypted, kept staging backup (AUTH 3: Paul runs it)

Take it **after** step 2, and **no more than 12 hours before** 0136 (step 4).

**Run:** workflow **Database backup (verified)** with:
- `source` = `staging`
- `keep_staging` = ticked
- `keep_days` = `30`

Environment: `staging-backup`.

**Check in the log (one of each):**
- `Backing up: staging (project pwznauyioqykdwodwpvx, aws-0-eu-central-1.pooler.supabase.com:5432, certificate and host name verified)`
- `CA certificate: … SHA-256 807025ad…`
- `source TLS (verify-full): SSL connection …`
- `source stage: 135 applied, last 0135_push_token_possession.sql`
- `RESTORE VERIFIED: every row count, data hash …`
- `encrypted file opens with the passphrase and holds: … roles.sql … schema.sql … data.sql … security.sql … counts.txt`
- `Kept: courtbook-staging-<date>.tar.gpg  sha256 <64 hex>`

**Then:**
1. Download the artifact from the run page.
2. On your Mac, in Terminal, run `shasum -a 256 ~/Downloads/<file>.tar.gpg`. It must print the same 64 characters as the Kept line.
3. Keep the file in your own storage.
4. Send Main the **run ID** (the long number at the end of the run's address, `…/actions/runs/<run ID>`; not the `#N` in the run list) and the **sha256**. Those two values are the `evidence` for 0136. The passphrase never goes into chat.

**Stop if:** the run failed, any line above is missing, or the sha256 differs. Then take a new backup.

## Step 4: migrations 0136 → 0149, one run each (AUTH 4.1 … 4.14: one yes per file)

**Run:** workflow **Staging database**, environment `staging-db`, with these fields:

| Field | Value |
|---|---|
| `action` | `apply` |
| `migrations` | the one number, e.g. `0136` |
| `authorize` | the phrase from the table below, exactly |
| `confirm_ref` | `pwznauyioqykdwodwpvx` |
| `expected_sha` | `5ed3368a3ea02c21ae12c381eb13ea61746206da` |
| `evidence` | **0136 only**: `<backup run ID> <sha256>` from step 3 |

| # | `migrations` | `authorize` |
|---|---|---|
| 4.1 | `0136` | `apply 0136 club roles on staging` |
| 4.2 | `0137` | `apply 0137 club money on staging` |
| 4.3 | `0138` | `apply 0138 club portal reads on staging` |
| 4.4 | `0139` | `apply 0139 club desk on staging` |
| 4.5 | `0140` | `apply 0140 first owner on staging` |
| 4.6 | `0141` | `apply 0141 booking notes on staging` |
| 4.7 | `0142` | `apply 0142 late arrival on staging` |
| 4.8 | `0143` | `apply 0143 staff close on staging` |
| 4.9 | `0144` | `apply 0144 shorten booking on staging` |
| 4.10 | `0145` | `apply 0145 reschedule proposals on staging` |
| 4.11 | `0146` | `apply 0146 club customers on staging` |
| 4.12 | `0147` | `apply 0147 desk history on staging` |
| 4.13 | `0148` | `apply 0148 club onboarding on staging` |
| 4.14 | `0149` | `apply 0149 internal helper grants on staging` |

**What every run must show**, in this order:
1. The three gate steps green (as in step 2).
2. **0136 only:** the placement job prints `verified staging backup: run <n> …` and `BACKUP_IMPLEMENTATION=5ed3368a… f09b80fd…`.
3. **0136 only:** the step **"0136: verified staging backup before anything is written"** is green, with the line `0136: verified staging backup ok, stage 135|0135_push_token_possession.sql`.
4. `<n>: authorized, byte for byte the manifest's; running the preflight before applying`
5. `c090_<n>_preflight.sql: every required check ok`
6. `applied 1 migration(s)`
7. `c090_<n>_postcheck.sql: every required check ok`
8. `demo seed applied (idempotent)`
9. **0149 only:** nothing is pending, so the same run continues with the API, booking-protection (smoke) and cancellation checks. All must be green.

Then send Main the run's address (it contains the run ID). Wait for Main's "OK <n>" before starting the next file.

Every one of these runs, even a red one, ends with the step **"Stage attestation (read only, every run that connected)"**. It reads what the database itself has recorded. If a run goes red **after** its migration committed, the attestation shows that number as applied. Main reads it before saying OK or giving the next step.

**Stop rules.** Stop at the first red line, never re-run a red step unread, and read `INTERRUPTED-PROMOTION-RECOVERY-090.md`:

| What the run said | What it means | What to do |
|---|---|---|
| Refused before its preflight (phrase, order, pin, bytes, backup, endpoint, CA) | Nothing was applied | Correct the input. Run the same number again |
| 0136 refused for its backup (older than 12 h, other stage, other implementation, wrong sha256) | Nothing was written | Take a new backup (step 3) and run 0136 with the new `evidence` |
| Preflight STOP | Nothing was applied | Report the STOP line |
| Postcheck failed | The file **is** applied | Stop the whole sequence. Main writes a reviewed forward fix (0150 or later). The old website and the 0.8.0 apps keep working at every stage |
| "Undetermined", or the answer was lost after commit | The file may be applied | **Never re-run it.** Run `check`; the highest recorded number is the stage |

**Pausing.** Pausing between two files is safe. If a pause lasts more than a day, or a fix file was needed, take a new backup (step 3) before the next file.

**Database rollback.** There is none: every file is forward only. The step-3 backup is restored only into a scratch database for comparison, **never over staging**.

## Step 5: record the verified stage (AUTH 5)

1. **Paul runs `check`** (read only). Expected:
   - "Migrations on this branch not yet applied" shows `(none: every migration on this branch is applied; highest applied 0149)`;
   - Report shows `migrations applied: 141 … 0149_internal_helper_grants.sql` (141 at stage 0149: the 127, plus 0136–0149).
2. **Paul runs `verify`** with `confirm_ref` = `pwznauyioqykdwodwpvx`. The API, smoke and cancel checks must all be green.
3. **Paul runs `stage_attest`** (read only, environment `staging-db`). It must be green, and its step **"Stage attestation"** must show:
   - `STAGE ATTESTATION: staging=0149 contiguous=yes applied=141 applied_sha256=<64 hex> read_at=… run_id=<run ID> run_number=<#N>`;
   - in the run summary, the same values with `"ok": true`, `"read_only": "on"`, `"isolation": "repeatable read"`, `"project_ref": "pwznauyioqykdwodwpvx"`, and empty `gaps` and `unknown_names`.
4. **Paul says:** `record staging 0149 from run <run ID of the stage_attest run>`
5. **Main writes record 4.** One commit on `int/pilot-26nov-staging`, by fast-forward on the frozen numbered commit. It changes only `.github/tests/website-stage-compat/deployed-stages.txt`, replacing the single line `staging=0135` with exactly these three lines, in this order (the format agreed with Aux):
   ```
   staging=0149
   staging_attested_run_id=<that run ID>
   staging_applied_sha256=<the applied_sha256 that run attested>
   ```
   Main takes both values from the run's own attestation artifact `stage-attestation-<run ID>-1`, not from a message. This commit is the **build commit**. Main then checks:
   - `stage-record-verify.py` on the build commit's record, against that attestation: CONSISTENT;
   - `post-freeze-check.sh <drafts commit> <build commit>` (Aux's, in the agreed version; its first argument is always the drafts commit, which it promotes itself): it admits exactly that replacement;
   - CI on the build commit: website and app stage-compat are now green at 0149.

**Stop if:**
- `check` shows anything other than 0149 with nothing pending;
- any `verify` check is red;
- the attestation is not `ok`, not 0149, or shows a gap or an unknown name;
- the verifier is not CONSISTENT;
- post-freeze admits anything else.

## Step 6: staging website deployment and acceptance (AUTH 6)

Only after step 5. The 0.9.0 website needs 0149; at 0135 it is refused by design.

1. **Main prepares the website commit W:**
   - parents: `staging-web` `62c3fefb` (so the move is a fast-forward) and the build commit;
   - tree: exactly the build commit's tree;
   - subject starting `[no-deploy]`;
   - pushed only to a preparation branch, which deploys nothing.

   Main reports W's commit and tree.
2. **Paul says:** `deploy <W> to staging-web`
3. **Main fast-forwards `staging-web` to W.** Vercel `courtbook-staging` builds it.
4. **Paul checks** Vercel → `courtbook-staging` → Deployments: the newest `staging-web` deployment is **Ready** and its commit is W, not "Canceled".
5. **Paul runs `deployed_accept`** with:
   - `confirm_ref` = `pwznauyioqykdwodwpvx`
   - `expected_sha` = W
   - `worker_expected` = what step 2 recorded
   - `known_gaps` left empty

   It must be green; it checks the served commit and runs the browser journeys.
6. **Rollback** (website only), if anything is wrong: Main prepares a commit on `staging-web` whose tree is `62c3fefb`'s, and Paul says `deploy <commit> to staging-web`. The previous website works at 0149 (checked at every stage).

**Stop if:**
- the deployment is not W;
- Vercel says "Canceled" or "Error";
- `deployed_accept` is red.

## Step 7: mobile build handoff to Aux (handoff only; no build is authorized)

**Main sends Aux:**
- the build commit and its tree, `post-freeze-check <drafts commit> <build>` PASS, and the contract commit;
- the stage evidence: the `stage_attest` run ID named in the record, and its attestation artifact;
- W and the `deployed_accept` run.

**Aux confirms on the build commit:**
- release-verify passes;
- the native fingerprints equal the contract's;
- preflight is 32/32.

**The build guard** (Aux's `database-stage` job, as agreed in the contract):
- It reads the staging-db run history only to find attestations, never titles or successes as the stage.
- It stops a real build when:
  - a staging-db run is still in progress;
  - a run that connected has no attestation;
  - the record is not CONSISTENT with the newest attestation;
  - the newest attestation is older than **24 hours** (decision of 15 Dec);
  - the newest staging-db run has no attestation, for example a run refused before it connected.
- **Before the staging build campaign, and before any build or update more than 24 hours after the last one, Paul runs `stage_attest` once** (read only). It must be the newest staging-db run when the build starts.

Builds still need their own authorization.

## Outside this authorization

- Online payments.
- Push notifications: the sender and the `PUSH_ENABLED` switches.
- Photo uploads.
- The club fixture for device tests, `club_fixture_090_load`. It has its own phrase and is a separate yes.
- Everything on live: the database (at 0093), the production website, the store apps.

## A correction to the final 3 record

It says the 0136 backup step's queries run in "read-only transactions". On Supabase's pooler (Supavisor), the read-only setting passed in `PGOPTIONS` is ignored (finding of 9 Dec). The step is still read-only, because its two statements are plain `SELECT` reads of `staging_meta.applied`. In the local rehearsal the setting is in force, and zero transaction ids were assigned.
