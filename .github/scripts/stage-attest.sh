#!/usr/bin/env bash
# Staging stage attestation (format v2; brings #412 forward onto the approved 0.9.0 baseline, 15 Dec). The staging
# database's migration stage, READ FROM THE DATABASE (staging_meta.applied), never inferred from a workflow's title or
# success. staging-db.yml runs it at the end of every run that passed BOTH connection gates (the endpoint step and the
# reviewed CA step), whatever happened in between, and alone for the read-only action stage_attest.
#
#   stage-attest.sh <database url> <out.json>
#
# ONE psql session, ONE explicitly read-only, repeatable-read transaction (an SQL statement, not PGOPTIONS, which the
# Supabase pooler ignores): the transaction's own read-only flag and isolation, the database clock and every row of
# staging_meta.applied come from the same snapshot. Nothing is written. Writes <out.json> in every case:
#   ok              true only when the read succeeded inside a read-only transaction
#   stage           highest 4-digit migration number recorded (e.g. "0149"), or null
#   applied         every recorded name, in name order (C collation); applied_count
#   applied_pairs   every recorded [name, sha] in that order (sha: the run's 7-character commit the apply step recorded)
#   applied_sha256  sha256 of the lines "<name>|<sha>\n" in that order, recomputable from applied_pairs (decision 4 of
#                   the review of 15 Dec: the shared digest; the stage record carries it)
#   gaps            migration files of THIS checkout numbered at or below the stage that are not recorded (a partial
#                   batch, a skipped number, an undo out of order); contiguous = no gap
#   unknown_names   recorded names with no file in this checkout (applied from another branch, or renamed)
#   read_at         the database's clock (UTC), from the same transaction
#   project_ref     the ref the job's endpoint step parsed and validated (REF), for the consumer to compare
#   run_id          GITHUB_RUN_ID: the run's API identity (its address: …/actions/runs/<run_id>); run_attempt
#   run_number      GITHUB_RUN_NUMBER: the "#N" GitHub shows in the run list (for people, not for lookups)
#   sha             GITHUB_SHA, the commit the run checked out; workflow_ref, ref, action, migrations: what ran
#   producer        git blob ids of THIS script and of staging-db.yml as checked out and executed (decision 6: the
#                   consumer compares them with the blobs at the run's head_sha and with the build's)
# Exit 0 with one summary line; 1 (with ok=false and a reason in the file) when it could not read.
set -uo pipefail
db=${1:?database url}; out=${2:?out.json}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); root=$(cd "$here/../.." && pwd)
raw=$(psql "$db" -X -q -At -F '|' -v ON_ERROR_STOP=1 <<'SQL' 2>&1
begin transaction isolation level repeatable read, read only;
select 'meta', current_setting('transaction_read_only'), current_setting('transaction_isolation'),
       to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), (to_regclass('staging_meta.applied') is not null)::text;
select 'row', name, coalesce(sha, '') from staging_meta.applied order by name collate "C";
commit;
SQL
); rc=$?
RAW="$raw" RC="$rc" ROOT="$root" OUT="$out" python3 -I - <<'PY'
import hashlib, json, os, re, sys
env = os.environ
def blob(p):   # the git blob id of a file as it is on disk (what ran), the same id git and the contents API give
    try:
        data = open(os.path.join(env["ROOT"], p), "rb").read()
    except OSError:
        return None
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
base = {"v": 2, "project_ref": env.get("REF", ""), "run_id": env.get("GITHUB_RUN_ID", ""),
        "run_attempt": env.get("GITHUB_RUN_ATTEMPT", ""), "run_number": env.get("GITHUB_RUN_NUMBER", ""),
        "sha": env.get("GITHUB_SHA", ""), "workflow_ref": env.get("GITHUB_WORKFLOW_REF", ""), "ref": env.get("GITHUB_REF_NAME", ""),
        "producer": {p: blob(p) for p in (".github/scripts/stage-attest.sh", ".github/workflows/staging-db.yml")},
        "action": env.get("ACTION", ""), "migrations": env.get("MIGRATIONS", "")}
def refuse(reason):
    json.dump({**base, "ok": False, "reason": reason}, open(env["OUT"], "w"), indent=1)
    print(f"::error::stage attestation: {reason}")
    sys.exit(1)
lines = env["RAW"].splitlines()
meta = [l.split("|") for l in lines if l.startswith("meta|")]
if env["RC"] != "0" or len(meta) != 1:
    last = (lines[-1] if lines else "no answer")[:200]
    refuse("staging_meta.applied could not be read in one read-only transaction (not the staging database, or never "
           f"initialised): {re.sub(r'postgres(ql)?://[^ ]*', '<address>', last)}")
_, ro, iso, read_at, marker = meta[0]
if ro != "on" or iso != "repeatable read":
    refuse(f"the read was not a read-only repeatable-read transaction (read_only={ro}, isolation={iso})")
rows = [l.split("|", 2)[1:] for l in lines if l.startswith("row|")]
names = [n for n, _ in rows]
files = sorted(f for f in os.listdir(os.path.join(env["ROOT"], "supabase/migrations")) if re.match(r"^[0-9]{4}_.*\.sql$", f))
nums = sorted({n[:4] for n in names if re.match(r"^[0-9]{4}_", n)})
stage = nums[-1] if nums else None
gaps = [f for f in files if stage and f[:4] <= stage and f not in names]
unknown = [n for n in names if n not in files]
a = {**base, "ok": True, "read_only": ro, "isolation": iso, "read_at": read_at, "stage": stage,
     "contiguous": not gaps, "gaps": gaps, "unknown_names": unknown, "applied_count": len(names),
     "applied_sha256": hashlib.sha256("".join(f"{n}|{s}\n" for n, s in rows).encode()).hexdigest(), "applied": names,
     "applied_pairs": [[n, s] for n, s in rows]}
json.dump(a, open(env["OUT"], "w"), indent=1)
print(f"STAGE ATTESTATION: staging={stage or 'none'} contiguous={'yes' if not gaps else 'NO'} applied={len(names)} "
      f"applied_sha256={a['applied_sha256']} read_at={read_at} run_id={base['run_id']} run_number={base['run_number']}"
      + (f" gaps={' '.join(gaps)}" if gaps else "") + (f" unknown={' '.join(unknown)}" if unknown else ""))
PY
