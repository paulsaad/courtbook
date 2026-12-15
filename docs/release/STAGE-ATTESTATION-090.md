# Staging stage attestation: producer/consumer contract (Main ↔ Aux, proposed 15 Dec)

This brings #412 forward onto the approved 0.9.0 baseline (Final 3, #494/#495). It answers the review of 15 Dec: a candidate that cannot produce mobile builds is not frozen.

**The rule.** The staging database's stage is what `staging_meta.applied` says, read from the database. A workflow's title or success is never the stage. This document is the contract between Main (producer: `staging-db.yml`) and Aux (consumer: the build and update guards, and the post-freeze check). Nothing is integrated until Aux accepts it or proposes changes.

## 1. Producer (Main): what every staging-db run leaves

**When the attestation is taken.**
- **Every run that passed both connection gates** (`Refuse anything but staging`, `id: target`; then `Reviewed Supabase CA certificate`, `id: ca`) runs the step `Stage attestation (read only, every run that connected)`. It runs whatever failed in between (`if: always()` plus both gates' `ok`).
- **A run that did not pass both gates** never connects. It takes no attestation and keeps no artifact.
- **The action `stage_attest`** does only this: the gates, Connect, the pending list, the attestation and Report. It writes nothing. It still needs the `staging-db` approval.

**What is read.** One psql session and one SQL transaction:

```sql
begin transaction isolation level repeatable read, read only;
select 'meta', current_setting('transaction_read_only'), current_setting('transaction_isolation'), <database clock UTC>, <marker>;
select 'row', name, coalesce(sha, '') from staging_meta.applied order by name collate "C";
commit;
```

- The read-only flag and the isolation level are read inside that same transaction and must be `on` and `repeatable read`.
- `PGOPTIONS` is not used: Supabase's pooler ignores it.

**The artifact.**
- **Name:** `stage-attestation-<run ID>-<run attempt>`. It holds one file, `stage-attestation.json`, and is retained for 90 days.
- **Kept even when the read failed.** A failed read is kept with `ok: false` and a reason. It is evidence, never a stage.

**Format v2.**

| Field | Meaning |
|---|---|
| `v` | `2` |
| `ok` | `true` only for a successful read-only read |
| `reason` | only when `ok` is false |
| `read_only`, `isolation` | as the database reported them inside the transaction |
| `read_at` | the database clock, UTC, `YYYY-MM-DDTHH:MM:SSZ`, from the same transaction |
| `project_ref` | the ref the endpoint step parsed and validated (must be `pwznauyioqykdwodwpvx`) |
| `stage` | the highest 4-digit number recorded, e.g. `"0149"`, or `null` |
| `applied`, `applied_count` | every recorded name, in name order (C collation) |
| `applied_sha256` | sha256 of the lines `<name>\|<sha>\n` in that order. `sha` is the 7-character commit the apply step recorded |
| `gaps`, `contiguous` | migration files of the run's commit numbered at or below `stage` that are not recorded |
| `unknown_names` | recorded names with no file in the run's commit |
| `run_id`, `run_attempt` | `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`. The **run ID** is the API identity, the number in the run's address `…/actions/runs/<run ID>` |
| `run_number` | `GITHUB_RUN_NUMBER`, the `#N` in the run list. For people only; never used to look anything up |
| `workflow_sha`, `ref`, `action`, `migrations` | what ran |

**Run titles.** `run-name: "Staging database: <action> <migrations>"`. Titles are for people, and for an early warning at most. They are never stage evidence.

## 2. The stage record (`deployed-stages.txt`) and post-freeze record 4

**Today:** `staging=0135`.

**Record 4 (after 0149):** the frozen file with that one line replaced by exactly three lines, in this order. Every other line stays byte for byte, and no other path changes:

```
staging=0149
staging_attested_run_id=<run ID, digits>
staging_applied_sha256=<64 lower-case hex: applied_sha256 of that run's attestation>
```

- **The run named** is a successful `stage_attest` run taken after 0149, recommended for its clean read. Any run whose attestation reads 0149, contiguous, is acceptable.
- **Requested of Aux, `post-freeze-check.sh`:** accept exactly this replacement. Today it accepts only `staging=0135` → `staging=0149`, so the three-line record is refused (observed in the rehearsal, W-obs). The format check is offline: the two values must be digits and 64 hex. The build guard checks them against GitHub.
- **Retired:** `staging_confirmed_run`, which `stage-record-check.mjs` reads today as a run number. Every guard now names runs by **run ID**: the backup proof's `evidence` (`<backup run ID> <sha256>`) and `staging_attested_run_id`.

## 3. Consumer (Aux): the build and update stage guard

This applies to the `database-stage` job of `mobile-build.yml` and of `mobile-update.yml` (publish and check), for the staging app. It needs `actions: read` (already granted) and no secret.

1. **List staging-db.yml runs,** newest first, until the run named by `staging_attested_run_id` is reached. If it is not reached, the history is incomplete: **UNKNOWN**.
2. **Classify every run from the named run onwards:**
   - Not `completed` (queued or in progress): **UNKNOWN**. An apply may be running.
   - Completed, and its `staging` job's two gate steps did not both conclude `success` (jobs API; this includes a job that never started): it never connected. Skip it.
   - Otherwise it must have the artifact `stage-attestation-<run ID>-<its latest attempt>`. Missing or expired: **UNKNOWN**.
3. **Pick the two attestations:**
   - `latest` is the newest attestation found in step 2.
   - `anchor` is the named run's attestation, its latest attempt.
4. **Run Main's verifier:** `python3 -I .github/scripts/stage-record-verify.py .github/tests/website-stage-compat/deployed-stages.txt --anchor <anchor.json> --latest <latest.json>`. The default maximum age is 72 h.
5. **Act on its answer**, as the 11 Dec policy already does:
   - 0 CONSISTENT: go on.
   - 1 STALE: stop.
   - 3 UNKNOWN: a `checks_only` run warns and builds nothing; a real build or publish **stops**.
6. **Titles** may still be printed. Title-based derivation never turns a non-CONSISTENT verdict into a pass.

**The verifier's verdicts.** It is tested in `stage-attestation.sh`, 25 cases on a throwaway database.
- **UNKNOWN** for:
  - a record without the three lines;
  - an attestation that is missing, unreadable, in format 1, `ok: false`, not read-only, or of another project;
  - gaps below the stage, or unknown applied names;
  - an anchor of another run ID, for example the run number written in its place;
  - a `latest` attestation older than the anchor;
  - a `latest` attestation older than 72 h. That is stale evidence: run `stage_attest`.
- **STALE** for:
  - a record that is not what its own run attested;
  - a record ahead of the database (an undo or a partial batch);
  - a record behind the database (a committed migration whose run then failed);
  - the same stage with another applied set.
- **CONSISTENT** otherwise.

## 4. Proof on both sides before integration (WS4)

**Main, `.github/tests/staging-promotion-090.sh`.** A disposable database with real verified TLS, running the whole `staging-db.yml` from the promoted commit:
- W1b, W7b and W8b: every connecting run attests, refused ones included.
- W2/W3 b-cases: a refused endpoint, project or TLS setting attests nothing.
- W9: 0149 commits, a later check fails, and the red run attests 0149.
- W10: `stage_attest` is green, writes nothing and attests 0149.
- W11: record 4 in the format above, one path, CONSISTENT.
- W12: a later attestation with the same set is still CONSISTENT.
- W13: the database moves afterwards, and the record is STALE.

The attestation files of that run are handed to Aux as fixtures.

**Aux.** The `database-stage` jobs of `mobile-build.yml` and `mobile-update.yml`, with a fake `gh` serving runs, jobs and artifacts built from those fixtures, and a fake `eas`:
- they pass for record 4;
- they stop for:
  - an in-progress run;
  - a missing artifact;
  - a failed read;
  - a stale record;
  - a gap;
  - an unknown name;
  - the run number in place of the run ID;
  - an attestation older than 72 h.

Aux also runs `post-freeze-check <drafts commit> <build>` on record 4 (the first argument is the drafts commit, which the check promotes itself).

## 5. Integration once both halves are accepted

- One successor drafts revision: rc2 `30a6695d` + Main's branch (#485 lineage with this change) + Aux's consumer commit.
- One numbered revision: records 1–3, the same promotion diff as #491/#493/#495.
- Unchanged: application code, the 14 migration bytes, database tests and native fingerprints.
- #494 and #495 are kept.
