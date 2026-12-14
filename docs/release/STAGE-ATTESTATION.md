# Staging stage: the database decides (Main, 10 Dec night; draft, not merged)

Paul (10 Dec): successful workflow history cannot be the authoritative proof of the current database stage.

**The authority** is `staging_meta.applied` on the staging database. Each migration records itself there in its own
transaction, and each undo deletes its own row in its own transaction.

## What this draft adds to `staging-db.yml`

| | |
|---|---|
| `run-name` | `Staging database: <action> <migrations>` (Aux's request: his history reader can tell runs apart) |
| **Stage attestation** (step) | Runs at the end of EVERY run that reached staging (`if: always()`), whatever failed before it. It reads `staging_meta.applied` in one read-only, repeatable-read transaction and writes the stage, the exact applied set (`applied_md5`), any gaps below the stage, any applied names this branch does not have, and the database's clock. The result goes into the run summary and a 90-day artifact `stage-attestation-<run number>`. |
| `stage_attest` (action) | The attestation alone (plus the existing read-only Connect, Check and Report). It still needs the staging-db environment approval, like every action. |
| `stage-record-verify.py` | Checks the record (`deployed-stages.txt`) against an attestation: **CONSISTENT** (0), **STALE** (1: ahead, behind, or another applied set), **UNKNOWN** (3: no or unreadable attestation, gaps, foreign names). The workflow prints it for information; the build guard enforces it. |

## The cases Paul named

| Case | What the attestation shows | Verdict against a record that missed it | Test |
|---|---|---|---|
| A migration committed, then the workflow failed | the migration (recorded in its own transaction); the run is red | STALE (behind) | S2 |
| A partially applied batch | exactly the committed part | STALE (ahead), if the whole batch was recorded | S3 |
| A rollback that committed | the row gone | STALE (ahead) | S4, S4b |
| A rollback out of order, a skipped file | a gap below the stage | UNKNOWN, never consistent | S5, S5b |
| A migration applied from another branch | a name this branch does not have | UNKNOWN | S6 |
| A stale record, either direction (candidate 9's `0122` against `0135`) | the real stage | STALE | S7, S7b |
| Same number, different set (a re-applied migration) | `applied_md5` differs | STALE (set), when the record carries `staging_applied_md5` | S8, S8b |
| Incomplete history (no attestation found, or unreadable) | — | UNKNOWN | S10, S10b |
| Not the staging database | refused; nothing is created | — | S11, S11b |

`.github/tests/stage-attestation.sh`: **18 of 18** on a local throwaway database. `staging-verify-steps.py` (in CI)
also proves that the attestation runs for every action, also after a failure; that `stage_attest` changes nothing;
and the `run-name`.

## The record, from the next reviewed update on

```
staging=0135
staging_confirmed_run=<the run whose attestation shows 0135>
staging_applied_md5=<that attestation's applied_md5>
```

Aux's `stage-record-check.mjs` (#407) finds the most recent run that reached staging. With this draft it reads that
run's attestation artifact, not the run's success, and answers UNKNOWN when the history is incomplete.

**Not changed here:** the record still says `staging=0122` on int (follow-up F-BR1). Updating it is a reviewed change
that needs an attestation run, and that needs Paul's go.
