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

The consumer is `.github/scripts/stage-attestation-check.mjs`, fed by `.github/scripts/stage-evidence-fetch.sh`. It uses the workflow token only (`actions: read`, `contents: read`; no database credential). Retired: `stage-record-check.mjs` and `stage-record-verify.py`.

The independent review of 15 Dec kept three of Aux's rules that are stronger than the first draft of this section: whole-revision provenance (3), the exact inventory re-derived from the pairs (5), and attempt-aware selection of the latest evidence (2, 4). They are part of this contract.

**A real build or update goes on only when all of these hold.**
1. **Record.** The record has exactly the three lines of §2, each once, typed, in that order. `staging` equals the build's highest migration number. No other `staging*` key; `staging_confirmed_run` is refused.
2. **History, the named run and the latest runs.**
   - **The whole history is read:** every page of the workflow's runs. The number of runs read equals GitHub's `total_count`, and no run appears twice. Otherwise: unverifiable or contradicted.
   - **No staging-db run anywhere is queued or in progress:** unverifiable.
   - **The runs examined:** the named run, the newest run by run ID, the run whose latest attempt **started** last, and the run whose latest attempt **finished** last (`updated_at`). A rerun of an old run therefore counts as the latest evidence, however it overlapped the others, and must itself be proven.
   - **Each examined run's detail agrees with its history entry:** the same commit, workflow, branch and event, or contradicted; the same attempt and status, or unverifiable (it changed while being read).
   - **Each examined run** is this repository's `staging-db.yml`, `workflow_dispatch`, on `int/pilot-26nov-staging`, at its **latest attempt**, and that attempt is `completed`.

   A conclusion of success or failure does not matter (decision 8).
3. **Provenance (decision 6, whole revision).**
   - Each examined run's commit (`head_sha`, fetched with its trees only) differs from the build commit in **nothing but the stage record**. So the workflow, the producer, the endpoint and CA gates, the migrations, preflights and manifest it executed are all the build's. In particular, the blobs of `staging-db.yml` and `stage-attest.sh` at `head_sha` equal the build's.
   - The attestation's `producer` blob ids equal the build's.
   - The build's own `staging-db.yml` runs `bash .github/scripts/stage-attest.sh` and keeps `stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}`.
4. **The artifact** `stage-attestation-<run ID>-<that run's latest attempt>` exists, with:
   - `v: 2`, `ok: true` (`ok: false` or no artifact: unverifiable);
   - `read_only` `on`, `isolation` `repeatable read`;
   - `run_id`, `run_attempt` and `sha` equal to that run's;
   - `project_ref` `pwznauyioqykdwodwpvx`;
   - `read_at` not before that attempt started.

   An artifact only for an older attempt does not count (decision 7).
5. **Inventory (decision 5), re-derived, never trusted.** In each attestation:
   - `applied_pairs` is a list of `[name, sha]`: names `^[0-9]{4}_[a-z0-9_]+\.sql$`, shas lower-case hex, no duplicate name, in C order;
   - `applied` equals their names; `applied_count` equals their number;
   - `stage`, `gaps`, `contiguous` and `unknown_names` equal what the pairs imply;
   - the names are **exactly** the build commit's `supabase/migrations/NNNN_*.sql` names (no missing, no extra);
   - `applied_sha256` recomputed from the pairs equals the stated value;
   - `stage` equals `staging`.
6. **The named run's attestation** has `applied_sha256` equal to `staging_applied_sha256`. Each latest run's has the same value (nothing changed since).
7. **Age (decision 1).** Each latest run's `read_at` is at most **24 h** old and not in the future.

**Outcomes:**
- **Proven (0):** go on.
- **Contradicted (1):** the evidence disagrees, or was not written by the reviewed producer and revision. Stops always.
- **Unverifiable (3):** evidence missing, incomplete, in progress, a failed read, or too old. Stops a real build or update; `checks_only` warns.

Titles are never evidence.

**Tests.**
- `.github/tests/stage-attestation-check.test.mjs`: every rule, each planted defect asserted against its own reason.
- `.github/tests/stage-policy.sh`: the real job step of both workflows on a real git history, with a stub `gh`.
- `.github/tests/stage-attest-local.sh <ref>`: THE producer on a local database, decided by THE consumer.
- `.github/tests/build-workflow-run.sh`: the whole `mobile-build.yml` run, with fake EAS operations (§4).

### 3.1 B′: the closed-test build only (Aux, 19 Dec; proposed on `aux/093-closedtest-stagegate`, for Main's review)
The closed-test native branch stays off the release branch: the camera, the `closedtest` scope and its build tooling
must not enter the OTA tree. Its commit therefore never equals an attested int commit, so B refused even its
checks-only runs (#29 and #30, 19 Dec). For `mobile-build.yml` with **app = closedtest only**
(`STAGE_GATE_APP`), B is replaced by B′:
- the run's commit is **contained** in the build (`compare-<id>.txt`: GitHub compare status `ahead` or `identical`).
  Unknown → unverifiable; anything else → contradicted;
- the differences never touch `supabase/migrations/`, `staging-db.yml` or `stage-attest.sh` → otherwise contradicted.

R, W, H, A, T, E, D and F are unchanged, including the 24 h freshness and the producer blobs. Live, pilot and staging
builds and every update keep B exactly. Tests: `stage-attestation-check.test.mjs` (13 B′ cases).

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
