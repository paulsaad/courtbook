# 0.9.0 — final 3 revisions (after the independent review of #492 and #493)

Prepared 15 Dec 2026 by Main. Nothing is frozen, merged, migrated, deployed, backed up, built or activated. #490, #491, #492 and #493 are kept unchanged.

## Revisions

| | Commit | Tree | PR / branch |
|---|---|---|---|
| Final 3 drafts | `936bf5384857c638114e8614ae03d8ba6e96258f` | `96204adcaff43f29bb7fc83349d2c46bcb1765db` | #494 `rc/090-rc2-final3` |
| Final 3 numbered | `5ed3368a3ea02c21ae12c381eb13ea61746206da` | `8f9c86e1e89dd8843c672b662b6b0f4851b8d4fe` | #495 `rc/090-rc2-final3-numbered` |

**Drafts revision.** One merge on rc2 `30a6695d`, with two other parents:
- Main's #485 `e77a407d`, which fixes F1 and F2. It is one commit on `3976302f` and changes `.github/` only.
- Aux's `8ecb1309`, unchanged from #492.

**Numbered revision.** Parent: `936bf538`. It holds promotion records 1–3 only.
- The promotion diff is byte for byte the one in #491 and #493.

**What changed compared with #493.** `supabase/`, `src/`, `mobile/`, `scripts/` and `docs/` are identical to #493: migrations `d6095cd4`, `supabase` `e96d6997`, `src` `c7df44b1`, `mobile` `1ff96cec`. Exactly 10 files differ, all under `.github/`:
- `workflows/staging-db.yml`
- `workflows/workflow-checks.yml`
- `scripts/c090-backup-gate.sh` (new)
- tests:
  - `workflow-run.py` (new)
  - `fake-backup-api.py` (new)
  - `staging-db-order.py` (new)
  - `staging-db-tls.sh` (new)
  - `backup-proof-real-tree.sh` (new)
  - `staging-promotion-090.sh`
  - `staging-verify-steps.py`

The 8 backup implementation files are unchanged, so `IMPLEMENTATION_DIGEST` stays `f09b80fd…`.

## F1: safety gate ordering

The staging job (`staging-db.yml`) now runs in this order.

1. **Checkout.**
2. **`Refuse anything but staging` (`id: target`).** No connection is made in this step. It runs the existing checks, then:
   - `backup-target.py`, the parsed Session pooler validator. Its answer must name `STAGING_REF`.
   - `PGSSLMODE=verify-full` and the reviewed CA path are both required.
   - `PGHOSTADDR`, `PGSERVICE` and `PGSERVICEFILE` must be unset.
   - On success it records `ok=true`.
3. **`Reviewed Supabase CA certificate` (`id: ca`).** It runs `live-ca-check.sh`: exactly one certificate, a CA, not expired, and the pinned SHA-256 `807025ad…`. On success it records `ok=true`.
4. **`Connect (read only)`.** This is the first connection. It reports the TLS that psql negotiated and refuses an unencrypted session.
5. **`Migrations on this branch not yet applied (read only)`.**
6. **`0136: verified staging backup before anything is written`.** This step is new.
   - It runs for `apply`, and only acts when `migrations` names 0136.
   - It runs `c090-backup-gate.sh`, with the same checks and messages as before: proof ok, start time, nothing applied since, stage equal. Its only queries are two `SELECT` reads (the read-only `PGOPTIONS` setting is in force locally but ignored by Supabase's pooler; see `EXECUTION-090-STAGING.md`).
7. **`Refuse a database that is not ours to initialise`.** This step holds the job's first write, the marker DDL.
8. **`Apply exactly the migrations named`.** For 0136 it runs the same gate script again. The apply step's own endpoint check is removed, because step 2 now covers the whole job.

Two other rules complete the ordering:
- **`Report`** runs with `always()`, and now only when both `target` and `ca` succeeded. Before this change it connected even after a refused endpoint.
- **Every other step** that can connect runs only after the gates have passed.

## F2: TLS enforcement

- **Job environment.** It sets `PGSSLMODE=verify-full` and `PGSSLROOTCERT=${{ github.workspace }}/.github/certs/supabase-ca.crt`, as in `db-backup.yml` and `live-db.yml`.
- **What `backup-target.py` refuses in the connection string:**
  - any `sslmode` but `verify-full`;
  - `sslrootcert=`, `host=` or any other parameter.

  So the job's verified TLS cannot be weakened from the secret.
- **What the first step refuses in the job itself:** a weaker mode, or another trust root.
- **Every psql the job starts** goes through libpq, including the ones started by its scripts and node programs. No step uses another database client.

## Acceptance requirements

| # | Requirement | Evidence |
|---|---|---|
| 1 | Wrong endpoint: zero connections, zero writes | Rehearsal W2a–W2h, W3a–W3c (whole workflow, real database): refused by the first step; 0 psql started, 0 connections reached the server (its connection log), 0 transaction ids, no Report. CI: `staging-db-order.py` O2a–O2k: 0 psql started. Control: the workflow before this change started psql twice on a wrong host, with no TLS settings (`old_workflow_control.txt`) |
| 2 | Missing or invalid 0136 proof: zero writes | W7a wrong sha256, W7b another backup implementation, W7c another stage, W7d 13 h old, W7e no evidence: refused by the new step before the first write; 0 transaction ids; 0136 not recorded; the init step did not run. Control W7x (the new step removed, i.e. the old order): the same refusal still writes (1 transaction id) |
| 3 | Wrong project, missing CA, weaker TLS, invalid certificate: fail closed | W2c live project, W3d `STAGING_REF` of another project, W5a CA missing, W5b another CA, W4a `PGSSLMODE=require`, W4b another trust root, W4c `PGHOSTADDR`, W3a–c `sslmode`/`sslrootcert` in the string: 0 connections. W6a a certificate from an untrusted CA, W6b a host-name mismatch: real handshakes fail, 0 connections reach the server, nothing written. `staging-db-tls.sh` (CI): 14 cases, 7 on the CA file and 7 real handshakes |
| 4 | Valid endpoint and backup: normal workflow succeeds | W8 (= A0136): 0136 applied through the whole workflow. Both jobs ran with the real proof step against the API stand-in. Proof, gates, byte check, preflight, apply, postcheck, record, Report. 24 connections, all verify-full, all over verified TLS. Then 0137–0149 as before: rehearsal 90/90 |
| 5 | Tests cover the workflow's actual step ordering | `workflow-run.py` executes both jobs from the YAML in `needs` order, each step under its own `if:` (implicit `success()`, `always()`, step outputs, `needs` outputs), with GITHUB_ENV and GITHUB_OUTPUT and secrets scoped to the GitHub environment. W0/O1 also check the order statically |
| 6 | GitHub tree lookup against the actual API | `backup-proof-real-tree.sh`, run in CI with the workflow token. GitHub's real answer for `936bf538` (3250 entries, not truncated, sha = commit) gives `f09b80fd…`; the same answer with one blob changed, or for another commit, is refused. The same holds locally for `5ed3368a`, `3976302f` and `1046676c`. The Dec 9 backup's commit `5a637985` is refused: an older implementation |
| 7 | Previously supported operations | W1 `check` succeeds as before: 9 connections, all verified TLS, nothing written. `staging-verify-steps.py`: the step map of every action, unchanged except for the two gates |
| 8 | 14 migration bytes, application, native fingerprints, earlier candidates | `migration_bytes.txt`: 14/14 equal to the manifest and to their drafts. `src`/`mobile`/`supabase` identical to #493. Native fingerprints staging `8bc51445…`, pilot `76f56534…` (clean tree `8f9c86e1`). #490–#493 untouched |
| 9 | One drafts and one numbered revision, hashes, CI | Above, and the CI section below |

## Other checks

All were run on the exact commits, with the contract read from Aux's `8ecb1309`.

- **`release-verify`:** drafts PASS, numbered PASS.
- **`post-freeze-check 936bf538 5ed3368a`:** PASS (16 paths, all from the promotion).
- **Tampering controls C0–C9:** the genuine revision passes, and all 9 tampered revisions are refused by both checkers.
- **Schema fingerprint:** `ae0d9b04…` at both stages.
- **Gate controls:** 37/37 caught.
- **Mobile node tests:** 79/79 at the drafts stage and 79/79 at the numbered stage.
- **Workflow checks run locally:** all pass. They cover order, verify-steps, proof 35/35, HTTP proof 72/72, backup TLS, credentials and the live steps.

## A limit to know before the staging run

The job's secret must now be exactly the Session pooler string that the staging backup workflow already accepts: `postgresql://postgres.pwznauyioqykdwodwpvx:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`, with either no `sslmode` or `sslmode=verify-full`.

- **What is confirmed:** staging-db runs have shown that host, that project ref and the database `postgres`.
- **What cannot be seen:** the `staging-db` environment's own copy of the secret. Its port and any parameters are therefore unknown.
- **If they differ:** every staging-db action is refused before connecting. Fix it by saving the same string as the `staging-backup` environment's secret.

## CI

**Numbered `5ed3368a`: all 7 jobs green.**
- Database checks 49509049821: database-regression success (72 suites PASS), browser-journeys success, stage-compat success.
- Mobile checks 49509049753 and 49509007049: success (checks, stage-compat, layout).
- Website checks 49509049726 and 49509007047: success.

**Drafts `936bf538`: green except the two stage-compat jobs at the recorded stage 0135.** These fail by design, as on #490 and #492: 0135 lacks the 0.9.0 backend (missing: 54 for the app, 73 for the website; regressions: 0).
- Database checks 49509044596: database-regression success, browser-journeys success, stage-compat failure (by design).
- Mobile checks 49509044556: checks success, layout success, stage-compat failure (by design).
- Workflow checks 49509044723: success, including the three new steps:
  - GitHub's real tree answer for `936bf538` gives the reviewed implementation;
  - the whole-run order test passes 24/24;
  - the staging TLS handshakes pass.
- Website checks 49509044567 and 49509006405: success.

No expectation was changed to make CI green. No job was skipped or timed out.

## Evidence

All files are in `evidence-final3/`:
- release-verify (both revisions), post-freeze, tampering controls and their script;
- fingerprints, native fingerprints, migration bytes;
- gate controls, rehearsal (90/90), `staging-db-order` (24/24), `staging-db-tls`;
- real-tree checks for both commits;
- the old-workflow control, node tests, local workflow checks.
