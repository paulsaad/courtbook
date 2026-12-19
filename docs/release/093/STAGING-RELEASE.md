# Staging release workflow (ops branch `ops/093-staging-release`; not in the s12 release)

One start runs a whole staging release, in this order, stopping at the first refusal or failure:

1. for each migration given: **Database backup (verified)** (staging, kept) → the backup proof
   (`staging-backup-proof.py`, c090: reviewed implementation, restored and compared, encrypted, ≤ 12 h, at the stage just
   before the migration) → **Staging database** `apply` of that migration with the backup as evidence and its own phrase;
2. if `website_sha` is given: **Staging database** `deployed_accept` for that commit (staging-web is at it, Vercel built
   it, the address serves it, the acceptance journeys pass: the log must say `DEPLOYED ACCEPTANCE: PASS`);
3. if `attest` is ticked: **Staging database** `stage_attest`, always last; the summary prints the three stage-record
   values (`staging=…`, the run id, `applied_sha256`) for Main's record commit.

Every run it starts is the existing workflow with all its gates, and still waits for its own environment approval
(`staging-backup`, `staging-db`) on GitHub. The release workflow holds no secret, never approves, never connects to a
database, and refuses to start while another backup or Staging database run is queued or running.

## Inputs (Actions → Staging release → Run workflow, from `int/pilot-26nov-staging`)
| Input | Example | Notes |
|---|---|---|
| migrations | `0162 0163` or empty | consecutive, each in a stage manifest |
| expected_sha | the full int commit | the run must be on exactly this commit |
| confirm_ref | `pwznauyioqykdwodwpvx` | as before |
| authorizations | `apply 0162 … on staging; apply 0163 … on staging` | each migration's own phrase, in order; empty with no migrations |
| website_sha | the full staging-web commit, or empty | runs deployed_accept |
| attest | ticked before an app update | prints the stage record values |

What you approve on GitHub: one `staging-backup` and one `staging-db` approval per migration, then one `staging-db` each
for deployed_accept and stage_attest. Nothing else to type.

## If it stops
Nothing after the failing step was started. Read the failing run's log. If a migration was applied, the next start
gives only the migrations that are left (shown: tests T17). Never re-run a migration whose postcheck failed.

## Before it can be started
GitHub lists a workflow only if a file of that name is on the default branch (`main`): adding
`.github/workflows/staging-release.yml` to `main` is a reviewed `[no-deploy]` merge (Paul), then the int fast-forward.

## Tests
`.github/tests/staging-release.py` (CI: Workflow checks) against a stand-in for the Actions API: 30 cases, including
order and inputs of every started run, each stop (backup failure, proof refusal, wrong stage, two Kept lines, apply
failure, acceptance without PASS, attestation at the wrong stage, approval never given, ambiguous runs, a busy staging),
every refusal before anything starts, and the recovery restart.
