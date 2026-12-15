# 0.9.0 — final 2 revisions (after the independent review of #491)

Prepared 14 Dec 2026 by Main. Nothing is frozen, merged, migrated, deployed, backed up, built or activated. #490 `77630b7c` and #491 `acea6982` are kept unchanged.

## Revisions

| | Commit | Tree | PR / branch |
|---|---|---|---|
| Final 2 drafts | `2cdecdb6b4a279b4e37b4b43cefbd07f0de76265` | `5ea5acefff176836795239b9220ffc0cfafb967a` | #492 `rc/090-rc2-final2` |
| Final 2 numbered | `1046676ced1d020af986cace57cc26ef2b9995d5` | `ebf56e97b3e850dce073487f6b1f2d1cf63f78c4` | #493 `rc/090-rc2-final2-numbered` |

- **Drafts revision.** One merge on rc2 `30a6695d`. Its parents are Main's #485 `3976302f` (the two findings) and Aux's `8ecb1309` (node tests). Compared with #490 it differs in exactly 7 files: the 5 files for the findings, plus Aux's test file and the contract.
- **Numbered revision.** Parent: `2cdecdb6`. It holds promotion records 1–3 only.
  - The promotion diff is identical to #491's.
  - `supabase/migrations` is `d6095cd4`, the same tree as #491.
  - `supabase/`, `src/`, `scripts/` and `mobile/release/` are identical to #491.
- **Subtrees.**
  - `src` `c7df44b1` is unchanged.
  - `mobile/` is `3d7b64aa` (drafts) and `1ff96cec` (numbered); both equal Aux's contract.

## Finding 1: backup provenance is bound to an immutable implementation

File: `.github/scripts/staging-backup-proof.py`. This applies to the 0136 use only (`BACKUP_PURPOSE=c090`).

- **Branch names are no longer used.** The script reads the run's own commit (`head_sha`) through `GET /repos/{repo}/git/trees/{head_sha}?recursive=1`. It refuses if:
  - the tree is truncated;
  - the tree belongs to another commit;
  - the run names no commit.
- **The digest it checks.** `IMPLEMENTATION_DIGEST = f09b80fd…d5b154` is the sha256 of the sorted `<blob> <path>` lines for these 8 files:
  - `.github/workflows/db-backup.yml`
  - `.github/certs/supabase-ca.crt`
  - `backup-restore-precheck.py`
  - `backup-target.py`
  - `db-security-detail.sql`
  - `db-security-restore.sql`
  - `db-snapshot.sql`
  - `live-ca-check.sh`

  A commit's blobs cannot be changed. A branch can be renamed, recreated or pushed to.
- **Every other condition is unchanged:** started by hand, success, the Kept line, sha256, the artifact, at most 12 h old, the target, TLS, stage, restore and encryption lines.
- **The rel080 use keeps its branch allow-list.** That use is outside this finding.
- **Tests.**
  - `staging-backup-proof-090.py`: 35/35.
    - P0: the constant equals this tree's digest, so changing any file fails CI until the constant is changed in the same reviewed change.
    - P1: any branch with the reviewed implementation is accepted.
    - P2–P4: one file changed, the workflow changed, or a file missing is refused.
    - P5: a change outside the set is accepted.
    - P6–P8: a truncated tree, another commit's tree, or no commit is refused.
  - `staging-backup-proof-http.py`: 72/72. The tree is read from the API with the token. The rel080 use never reads it.
- **Controls** (`evidence-final2/findings_controls.txt`):
  - The old logic fails P1–P8.
  - Appending one line to `db-backup.yml` fails P0.

## Finding 2: the 0136 gate parses the endpoint

File: `.github/workflows/staging-db.yml`, 0136 block. The substring test is replaced by `backup-target.py`, the validator `db-backup.yml` already runs on the same `STAGING_DB_URL` secret.

- **What it requires:**
  - scheme `postgres` or `postgresql`;
  - one host, exactly staging's Session pooler host `aws-0-eu-central-1.pooler.supabase.com`;
  - port 5432;
  - user `postgres.pwznauyioqykdwodwpvx`;
  - database `postgres`;
  - no parameter except `sslmode=verify-full`.
- **What it refuses:**
  - the direct host;
  - the live ref anywhere;
  - control characters;
  - a placeholder password.
- **Two further rules:**
  - Its answer must name this job's `STAGING_REF`.
  - No value is printed.
- **Shared with the backup proof.** `backup-target.py` is one of the files bound in finding 1. The 0136 gate and the backup therefore judge the endpoint with the same reviewed code.
- **Tests.**
  - `backup-tls.py` already covers this validator for both sources.
  - The rehearsal (66/66) runs the apply step with that one call pointed at a local twin with the same rules. It adds three cases, each refused with nothing applied:
    - G6e: another host with the project's name still in the string. The old check accepted this; it is the discriminating case.
    - G6f: an endpoint whose project is not `STAGING_REF`.
    - G6g: a `host=` parameter.
- **Control.** With the old line restored, G6e fails (49 of 66).
- **Limit.** The secret's real values cannot be seen here. The check fails closed if the secret is not the Session pooler string that the backup workflow already accepts.

## Verification

All run locally on the exact commits, with the contract read from Aux's `8ecb1309`.

- **`release-verify`**: drafts PASS, numbered PASS (`--integrated`). The lost-response files are UNCHANGED.
- **`post-freeze-check 2cdecdb6 1046676c`**: PASS, 16 paths, all from the promotion.
- **Tampering controls C0–C9**: the genuine revision passes. All 9 tampered ones are refused by both checkers.
- **Fingerprint**: `ae0d9b0491245be5e59a8613edd449c6` at both stages.
- **Native fingerprints** (clean tree `ebf56e97`): staging `8bc51445…`, pilot `76f56534…`. Both equal the contract.
- **Gate controls**: 37/37 caught.
- **Staging rehearsal** on `2cdecdb6`: 66/66.
- **Mobile node tests** (7 files): 79/79 at the drafts stage and 79/79 at the numbered stage. Aux's tests 2 and 15 now pass.
- **Database-level evidence carries over byte for byte from #491**, because `supabase/` is identical:
  - core 408/0;
  - 72/72 suites;
  - fee_online 61/0 with 19/19 mutants;
  - the owner-only money tests.

  CI's database regression re-runs it on both commits.

## CI

**Numbered `1046676c`: all green.**
- Database checks run 49409977303: database-regression success (72 suites PASS), browser-journeys success, stage-compat success.
- Mobile checks 49409977344 and 49409933919: success. This includes `release-manifest`; it was red on #491.
- Website checks 49409977391 and 49409933767: success.

**Drafts `2cdecdb6`: green except the two stage-compat jobs at the recorded stage 0135.** These fail by design, as on #490.
- What fails: 0135 lacks the 0.9.0 backend. Missing at that stage: 54 for the app, 73 for the website. Regressions: 0.
- Database checks 49409972484: database-regression success, browser-journeys success, stage-compat failure (by design).
- Mobile checks 49409972466: layout success, checks success, stage-compat failure (by design).
- Workflow checks 49409972473: success. This includes the new backup-proof tests and `backup-tls.py`.
- Website checks 49409972801 and 49409933651: success.

No expectation was changed to make CI green. No job was skipped or timed out.

## Evidence

All files are in `evidence-final2/`: release-verify, post-freeze, controls (and their script), fingerprints, native fingerprints, gate controls, rehearsal, node tests and the findings controls.
