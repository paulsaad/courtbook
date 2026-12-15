# Staging stage attestation: the shared contract (version 3, 15 Dec)

This contract is the review's ten decisions of 15 Dec, applied to Main's producer (#496) and Aux's consumer (`31bc823d` and its successor). Both halves implement exactly this. Nothing is integrated until both agree and the whole freeze-to-build rehearsal passes.

**The rule.** The staging database's stage is what `staging_meta.applied` says, read from the database. A workflow's title, success or failure never decides it (decision 8).

## 1. Producer (Main): `.github/scripts/stage-attest.sh`, run by `staging-db.yml`

There is one producer: Main's. Aux's `31bc823d` copy of `stage-attest.sh` is dropped at integration, and his local test runs Main's script.

**When the attestation is taken.**
- **Every run whose two connection gates both succeeded** (`Refuse anything but staging`, `id: target`; then `Reviewed Supabase CA certificate`, `id: ca`). The attestation runs at the end, whatever failed in between.
- **The read-only action `stage_attest`** does only this (plus Connect and Report).
- **A run that did not pass both gates** never connects and keeps nothing.

**What is read.** One psql session and one explicit `BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY` … `COMMIT`. That one transaction reads:
- its own read-only flag and isolation level, which must be `on` and `repeatable read`;
- the database clock;
- every row of `staging_meta.applied`.

**The artifact.**
- **Name:** `stage-attestation-<run ID>-<run attempt>`. It holds one file, `stage-attestation.json`, and is kept 90 days (decision 3).
- **Kept whatever the read answered.** A failed read is kept with `ok: false` and a `reason`.

**Fields of `stage-attestation.json`:**

| Field | Meaning |
|---|---|
| `v` | `2` |
| `ok`, `reason` | `ok: true` only for a successful read-only read |
| `read_only`, `isolation` | as reported inside the transaction |
| `read_at` | the database clock, UTC (`YYYY-MM-DDTHH:MM:SSZ`), same transaction |
| `project_ref` | the ref the endpoint step parsed and validated |
| `stage` | highest 4-digit number recorded, or `null` |
| `applied`, `applied_count` | recorded names in C order |
| `applied_pairs` | `[[name, sha], …]` in the same order. `sha` is the 7-character commit the apply step recorded (decision 4) |
| `applied_sha256` | sha256 of `"<name>\|<sha>\n"` over `applied_pairs`, recomputable from them (decision 4) |
| `contiguous`, `gaps` | files of the run's commit at or below `stage` that are not recorded |
| `unknown_names` | recorded names with no file in the run's commit |
| `run_id`, `run_attempt`, `run_number` | `GITHUB_RUN_ID` (API identity), `GITHUB_RUN_ATTEMPT`, `GITHUB_RUN_NUMBER` (`#N`, for people only) |
| `sha`, `workflow_ref`, `ref`, `action`, `migrations` | the run's commit (`GITHUB_SHA`) and what ran |
| `producer` | git blob ids of `.github/scripts/stage-attest.sh` and `.github/workflows/staging-db.yml` as executed (decision 6) |

## 2. The stage record and record 4 (decisions 2 and 9)

The frozen `deployed-stages.txt` line `staging=0135` is replaced, in place, by exactly these three lines in this order. Nothing else in the file or the tree changes:

```
staging=0149
staging_attested_run_id=<GitHub run ID>
staging_applied_sha256=<64 lower-case hex: that run's applied_sha256>
```

- **Where the values come from.** The run named is a run whose attestation for its latest attempt is `ok`, at 0149, contiguous, with no unknown names. Recommended: a successful `stage_attest` run. Both values are copied from that artifact.
- **`post-freeze-check.sh <drafts commit> <build commit>`** recomputes the exact expected tree: the frozen tree promoted, plus exactly those three lines. The two values are typed (a decimal run ID; 64 hex), and there is no file allow-list. Whether the values are true is decided by the build gate, from GitHub.
- **Retired:** `staging_confirmed_run`. Every guard names runs by run ID.

## 3. Consumer (Aux): the `database-stage` job of `mobile-build.yml` and `mobile-update.yml`

It uses the workflow token only (`actions: read`, `contents: read`; no database credential).

**A real build or update goes on only when all of these hold.**
1. **Record.** The record has exactly the three lines above, each once, typed. `staging` equals the build's highest migration number.
2. **The named run and the latest staging-db run** (newest by run ID) are each:
   - this repository's `staging-db.yml`, `workflow_dispatch`, on `int/pilot-26nov-staging`;
   - at their **latest attempt**, and that attempt is `completed` (decision 7).

   A conclusion of success or failure does not matter (decision 8). A run or attempt still queued or in progress: unverifiable.
3. **Producer binding (decision 6).** At each run's `head_sha`:
   - the blobs of `staging-db.yml` and `stage-attest.sh` (contents API) equal the build's own blobs;
   - they equal the attestation's `producer` blob ids.
4. **The artifact** `stage-attestation-<run ID>-<that latest attempt>` exists, with:
   - `v: 2`, `ok: true`;
   - `read_only` `on`, `isolation` `repeatable read`;
   - `run_id`, `run_attempt` and `sha` equal to that run's;
   - `project_ref` `pwznauyioqykdwodwpvx`.

   An artifact only for an older attempt does not count (decision 7).
5. **Inventory (decision 5).** In each attestation:
   - `applied` equals `[n for n, _ in applied_pairs]`;
   - no duplicates;
   - `applied_count` equals its length;
   - the names are **exactly** the build commit's `supabase/migrations/NNNN_*.sql` names: no missing, no extra;
   - `contiguous` is true; `gaps` and `unknown_names` are empty;
   - `applied_sha256` recomputed from `applied_pairs` equals the stated value;
   - `stage` equals `staging`.
6. **The named run's attestation** has `applied_sha256` equal to `staging_applied_sha256`. The latest run's has the same value (nothing changed since).
7. **Age (decision 1).** The latest attestation's `read_at` is at most **24 h** old and not in the future.

**Outcomes:**
- **Proven (0):** go on.
- **Contradicted (1):** the evidence disagrees, or was not written by the reviewed producer. Stops always.
- **Unverifiable (3):** evidence missing, incomplete, in progress, or too old. Stops a real build or update; `checks_only` warns.

Titles are never evidence.

## 4. Proof before integration (WS4)

**Main.** `.github/tests/stage-attestation.sh` runs the producer on a throwaway server, 18 cases, in CI. `.github/tests/staging-promotion-090.sh` drives the whole `staging-db.yml` on a disposable database over real verified TLS:
- every connecting run attests, refused ones included;
- a refused endpoint, CA or TLS setting attests nothing;
- 0149 commits, a later check fails, and the red run attests 0149;
- `stage_attest` is green, writes nothing and attests 0149;
- record 4 is one path and equals the attestation (digest recomputed, 141 names = the tree's 141 files).

**Integrated.** The same rehearsal continues through Aux's gates. A stub `gh` serves that rehearsal's runs, blobs and artifacts. The checks are:
- `post-freeze-check` on record 4;
- the `database-stage` job of `mobile-build.yml` and of `mobile-update.yml`: proven;
- the EAS steps with a fake `eas`;
- the stops for every case in §3.

## 5. Counts (decision 10)

| Stage | Migration files and recorded rows |
|---|---|
| 0135 | 127 (0001–0135; retired numbers have no file) |
| 0149 | 141 (+ the 14 of 0136–0149) |
