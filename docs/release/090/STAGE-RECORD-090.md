# 0.9.0 — staging stage record and database stage attestation (Aux, 15 Dec; review F1–F3 closed)

Closes the two release-infrastructure blockers from the execution-instruction review:
**(1)** the build and update gates decided on workflow titles and conclusions, not on database evidence;
**(2)** `post-freeze-check.sh` accepted only the literal `staging=0135 → staging=0149`, so Main's `staging_confirmed_run` line was refused.

Then closes the three findings of the review of `31bc823d`:
- **F1:** the producer's implementation must be bound to the reviewed revision;
- **F2:** the applied list must be validated independently;
- **F3:** `run_attempt` must be validated and artifact selection bound to the current attempt.

## 1. Applied-set digest (one definition, used everywhere)

`applied_names_sha256` = sha256 of the migration **file names** (`NNNN_name.sql`), sorted bytewise (C collation), each followed by `\n`.

- **Names only.** Anyone can recompute it from a commit: `git ls-tree --name-only <commit> supabase/migrations/ | python3 -I scripts/release/stage-record.py digest -`.
- **Contents are bound separately:** by the reviewed sha256 table (`expected-delta.sh`, `release-verify.sh`), and by F1 below (the run that applied them executed this build's bytes).
- **For #495 `5ed3368a` (141 files):** `51129c2435fc11a0f7de5e596be818f82723d57efb5d453f0c5ebd3a259375ee`.
- **Staging today:** 127 applied (0001…0135). That equals the branch's 127 files ≤ 0135; 141 at 0149.

## 2. Database stage attestation v2 (producer: `.github/scripts/stage-attest.sh`, run by `staging-db.yml`)

**How it is produced**
- One read-only, repeatable-read transaction on the database whose project ref the endpoint gate verified.
- It refuses to write anything:
  - without `GITHUB_RUN_ATTEMPT`;
  - when `staging_meta.applied` is missing;
  - when the transaction is not read only;
  - when a name is applied twice.

**Fields**

| field | value |
|---|---|
| `v` | `2` |
| `project_ref` | `STAGE_PROJECT_REF` (must be `pwznauyioqykdwodwpvx`) |
| `stage` | highest applied `NNNN` |
| `applied` | names from `staging_meta.applied` |
| `applied_count` | number of applied names |
| `applied_names_sha256` | §1 |
| `contiguous`, `gaps` | every branch file ≤ stage is applied |
| `unknown_names` | applied names with no branch file |
| `read_at` | database `now()`, UTC |
| `run_id`, `run_attempt`, `sha`, `action`, `workflow_ref` | from the GitHub run |
| `producer_blob` | git blob id of the producer file as it ran (F1) |

**Wiring for Main, in `staging-db.yml`, job `staging`.** Put it immediately before the `Report` step, so it is the last step that reads the database. Use exactly these two strings; the build gate checks that the build's own `staging-db.yml` contains them:

```yaml
      # Stage attestation (STAGE-RECORD-090.md §2): what the database has applied, read at the end of every run that
      # passed the endpoint and CA gates, whatever the action (check included); one artifact per attempt.
      - name: Stage attestation (read only)
        id: attest
        if: always() && steps.target.outputs.ok == 'true' && steps.ca.outputs.ok == 'true'
        env:
          STAGE_PROJECT_REF: ${{ env.STAGING_REF }}
          ACTION: ${{ inputs.action }}
        run: bash .github/scripts/stage-attest.sh "$DB" "$RUNNER_TEMP/stage-attestation.json"
      - name: Upload the stage attestation
        if: always() && steps.attest.outcome == 'success'
        uses: actions/upload-artifact@v4
        with:
          name: stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}
          path: ${{ runner.temp }}/stage-attestation.json
          if-no-files-found: error
          retention-days: 90
```

- **Project ref.** `STAGE_PROJECT_REF` is the job's `STAGING_REF`. The `target` step has already proven that the secret is exactly that project's Session pooler endpoint, and nothing runs if it did not.
- **Checkout.** The job's checkout must stay the default (`github.sha`). F1 compares the run's `head_sha` commit, so a step running another revision's files would defeat it.
- **Secrets.** No new secret. `DB` is already this job's.

## 3. Stage record 4 (`.github/tests/website-stage-compat/deployed-stages.txt`)

The frozen record's single line `staging=0135` is replaced by exactly these three lines, in place. Nothing else in the file changes:

```
staging=0149
staging_applied_sha256=51129c2435fc11a0f7de5e596be818f82723d57efb5d453f0c5ebd3a259375ee
staging_confirmed_run=<run id of the successful Staging database run that applied 0149>
```

**Rules**
- Write it with `python3 scripts/release/stage-record.py expected <frozen record> supabase/migrations <run id> > deployed-stages.txt`, and only after that run succeeded with its attestation.
- The run id is the only free value, a decimal of 6 or more digits.
- Any other `staging*` key, a duplicate line, or the old one-line form is refused.

## 4. Gates

**`post-freeze-check.sh <frozen> <build>`: does the tree match?** Unchanged by F1–F3.
- It recomputes the exact expected tree: the frozen tree plus record 4.
- It accepts only that tree or the frozen tree.
- There is no allow-list.

**`mobile-build.yml` / `mobile-update.yml` (staging), job `database-stage`: is the database proven?**

`stage-evidence-fetch.sh` reads with the workflow token only (`actions: read`, `contents: read`; no database credential):
- every Staging database run, all pages, each with its current attempt;
- the latest activity and the record's confirming run;
- for each of those, its commit, fetched as trees only and compared with the build commit (`git diff --name-only`);
- for each of those, only the artifact `stage-attestation-<id>-<current run_attempt>`.

`stage-attestation-check.mjs` decides:

| rule | proven only when |
|---|---|
| R record | well formed; stage and digest = the build's |
| W wiring | the build's `staging-db.yml` runs the producer and uploads the attempt-named artifact; the build has `stage-attest.sh` |
| A runs | confirming run and latest activity: this repo, `staging-db.yml`, `workflow_dispatch`, `int/pilot-26nov-staging`, current attempt completed/success; **no staging-db run queued or running** |
| **B revision (F1)** | each run's commit differs from the build commit in **nothing but the stage record**. That covers workflow, producer, endpoint gate, CA certificate, migration bytes, preflights and manifest. The attestation's `producer_blob` is the build's `stage-attest.sh` blob |
| **T attempt (F3)** | "latest" = the run whose current attempt **started last**, over all runs (a rerun of an old run counts). Its artifact is the current attempt's; `run_id`, `run_attempt` and `sha` match the run; `read_at` is not before that attempt started |
| **E applied (F2)** | `applied` is a list of well-formed names (`^[0-9]{4}_[a-z0-9_]+\.sql$`) with no duplicates. Count, digest, stage, gaps, `contiguous` and unknown names are **recomputed from the list** and must equal the declared values. The set must equal the build's migrations exactly; project is staging; the digest equals the record's |
| F freshness | the latest attestation is ≤ 24 h old and not in the future |

**Outcomes**

| outcome | real build or update | checks-only |
|---|---|---|
| proven | goes on | goes on |
| unverifiable (missing, failed, cancelled, running, stale, gap, not comparable, unreachable) | **stops** | warns |
| contradicted (anything that disagrees or was tampered with) | **stops** | **stops** |

**In practice:** run "Staging database" → `check` shortly before a staging build or update.

## 5. Qualification (15 Dec)

| check | result |
|---|---|
| `node --test .github/tests/stage-attestation-check.test.mjs` | 73/73: 6 genuine states proven (including a rerun attempt 2 and an old run re-run on the reviewed revision); 67 single planted defects refused, each for its intended reason (11 F1, 12 F2, 15 F3 controls) |
| `bash .github/tests/stage-policy.sh` | 52/52: real workflow step of both workflows, real git history (frozen → record 4, plus commits with a modified producer, workflow or migration), stub `gh` only; the deciding line is printed for every case; fails if the real checkout changes |
| `bash .github/tests/stage-attest-local.sh 5ed3368a` | 9/9: the real producer on a local Postgres with #495's 141 names; producer digest = record digest; F1 modified producer refused; F2 duplicate applied row → no attestation; F3 no run attempt → no attestation |
| fetch script against real GitHub (read only, shallow clone of #495) | 346 runs over 4 pages; latest activity 49032060410; run commit fetched trees only (0 blobs) and compared; #495 correctly reported as not wired |
| `bash scripts/release/release-gate-controls.sh` | see the commit's notice on #486 |
