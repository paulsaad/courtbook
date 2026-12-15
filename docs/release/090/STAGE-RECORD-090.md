# 0.9.0 — staging stage record and database stage attestation (Aux, 15 Dec)

Closes the two release-infrastructure blockers from the execution-instruction review:
**(1)** the build and update gates decided on workflow titles and conclusions, not on database evidence;
**(2)** `post-freeze-check.sh` accepted only the literal `staging=0135 → staging=0149`, so Main's `staging_confirmed_run` line was refused.

## 1. Applied-set digest (one definition, used everywhere)

`applied_names_sha256` = sha256 of the migration **file names** (`NNNN_name.sql`), sorted bytewise (C collation), each followed by `\n`.

- **Names only.** It never uses database-side hashes or contents (#412 v1 had md5 over `name:sha`). Anyone can recompute it from a commit: `git ls-tree --name-only <commit> supabase/migrations/ | python3 -I scripts/release/stage-record.py digest -`.
- **Contents are pinned elsewhere.** The reviewed sha256 of 0136–0149 and the applied-blob digest of 0001–0135 are checked by `expected-delta.sh` and `release-verify.sh`.
- **For #495 `5ed3368a` (141 files):** `51129c2435fc11a0f7de5e596be818f82723d57efb5d453f0c5ebd3a259375ee`.
- **Staging today:** 127 applied (0001…0135, from staging-db run logs). That equals the branch's 127 files ≤ 0135, with nothing pending.

## 2. Database stage attestation v2 (producer: `.github/scripts/stage-attest.sh`, run by `staging-db.yml`)

**How it is produced**
- One read-only, repeatable-read transaction on the database whose project ref the endpoint gate verified (`STAGE_PROJECT_REF`).
- It writes `stage-attestation.json`, uploaded as artifact **`stage-attestation-<github.run_id>`**.

**Fields**

| field | value |
|---|---|
| `v` | `2` |
| `project_ref` | `STAGE_PROJECT_REF` (must be `pwznauyioqykdwodwpvx`) |
| `stage` | highest applied `NNNN` |
| `applied` | sorted names from `staging_meta.applied` |
| `applied_count` | number of applied names |
| `applied_names_sha256` | §1 |
| `contiguous`, `gaps` | every branch file ≤ stage is applied |
| `unknown_names` | applied names with no branch file |
| `read_at` | database `now()`, UTC |
| `run_id`, `run_attempt`, `sha`, `action`, `workflow_ref` | from the GitHub run |

**Main wires it into `staging-db.yml`:** at the end of every run that connected (all actions), and `check` must produce one. It needs no new secret; the database URL is already in that job only.

## 3. Stage record 4 (`.github/tests/website-stage-compat/deployed-stages.txt`)

The frozen record's single line `staging=0135` is replaced by exactly these three lines, in place. Nothing else in the file changes:

```
staging=0149
staging_applied_sha256=51129c2435fc11a0f7de5e596be818f82723d57efb5d453f0c5ebd3a259375ee
staging_confirmed_run=<run id of the successful Staging database run that applied 0136–0149>
```

**Rules**
- Write it with `python3 scripts/release/stage-record.py expected <frozen record> supabase/migrations <run id> > deployed-stages.txt`, and only after that run succeeded with its attestation.
- The run id is the only free value, a decimal of 6 or more digits.
- Any other `staging*` key, a duplicate line, or the old one-line form is refused.

## 4. Gates

**`post-freeze-check.sh <frozen> <build>`: does the tree match?**
- It recomputes the exact expected tree: the frozen tree with record 4 built by `stage-record.py` from the build's own migration names and the build's run id.
- It accepts only that tree or the frozen tree itself.
- There is no allow-list. It does not prove that the run is real; the build gate does.

**`mobile-build.yml` / `mobile-update.yml` (staging), job `database-stage`: is the database proven?**
- `stage-evidence-fetch.sh` reads, with the workflow token (`actions: read`, no database credential):
  - the Staging database runs;
  - the confirming run and the latest run;
  - each run's `staging-db.yml` blob at its `head_sha`;
  - each run's attestation artifact.
- `stage-attestation-check.mjs` then decides:

| outcome | when | real build/update | checks-only |
|---|---|---|---|
| **proven (0)** | the record is well formed and equals the build's stage and digest; the confirming run and the latest run are each this repo, `staging-db.yml`, `workflow_dispatch`, branch `int/pilot-26nov-staging`, completed/success, workflow blob = the build's, attested v2 with matching `run_id`/`sha`/project ref, contiguous, no unknown names, stage/digest/count = the build's; the latest attestation is ≤ 24 h old and not in the future | goes on | goes on |
| **unverifiable (3)** | evidence missing: no artifact, run not found, latest run failed or still running, a later run without an attestation, too old, a gap, GitHub unreachable | **stops** | warns |
| **contradicted (1)** | evidence disagrees: another stage or applied set, unknown names, v1, another run's or commit's artifact, another project, a future or unreadable `read_at`, a modified workflow, another branch/event/workflow/repository, a malformed or contradictory record | **stops** | **stops** |

**In practice:** run "Staging database" → `check` shortly before a staging build or update, so the latest attestation is fresh.

## 5. Qualification (WS3, run on 15 Dec)

| check | result |
|---|---|
| `node --test .github/tests/stage-attestation-check.test.mjs` | 35/35 (2 genuine proven, 33 single planted defects refused, each with the expected outcome) |
| `bash .github/tests/stage-policy.sh` | 30/30: the real workflow step text of both workflows, real fetch and check scripts, stub `gh` only; genuine goes on; missing, stale, failed, offline, 0148, modified workflow, copied artifact, other applied set, bad record and old one-line record all stop a real build |
| `bash .github/tests/stage-attest-local.sh 5ed3368a` | 6/6: the real producer on a local Postgres built from #495's 141 names; producer digest = record digest; gap, unknown name, 0148 and non-staging database all refused |
| `bash scripts/release/release-gate-controls.sh` | 44/44 caught; genuine drafts, numbered, promoted and record-4 states pass; new controls 14a–14g (old one-line form, wrong digest, malformed run id, duplicate run line, 0148, extra key, edited header) caught by expected-delta and post-freeze-check |
