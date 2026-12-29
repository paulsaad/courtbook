#!/usr/bin/env bash
# Production's own stage attestation, read from production's own list (release_meta.applied) in ONE read-only,
# repeatable-read transaction. Independent of staging's in every part: another list, producer (this file), workflow
# (live-db.yml), environment, branch (main), project, artifact (production-attestation-<run>-<attempt>) and record
# (.github/tests/website-stage-compat/deployed-production.txt). The JSON has the same fields as staging's v2 plus
# "environment": "production", so the same rules can be applied to it (stage-attestation-check.mjs, STAGE_GATE_ENV=production).
# applied_pairs' second value: the commit that applied the file, or empty for the files proven by the structure when the
# list was started (live-ledger.sh).
#   production-attest.sh <database url> <out.json>
set -uo pipefail
db=${1:?database url}; out=${2:?out.json}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); root=$(cd "$here/../.." && pwd)
raw=$(psql "$db" -X -q -At -F '|' -v ON_ERROR_STOP=1 <<'SQL' 2>&1
begin transaction isolation level repeatable read, read only;
select 'meta', current_setting('transaction_read_only'), current_setting('transaction_isolation'),
       to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), (to_regclass('staging_meta.applied') is null)::text;
select 'row', name, coalesce(sha, '') from release_meta.applied order by name collate "C";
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
base = {"v": 2, "environment": "production", "project_ref": env.get("REF", ""), "run_id": env.get("GITHUB_RUN_ID", ""),
        "run_attempt": env.get("GITHUB_RUN_ATTEMPT", ""), "run_number": env.get("GITHUB_RUN_NUMBER", ""),
        "sha": env.get("GITHUB_SHA", ""), "workflow_ref": env.get("GITHUB_WORKFLOW_REF", ""), "ref": env.get("GITHUB_REF_NAME", ""),
        "producer": {p: blob(p) for p in (".github/scripts/production-attest.sh", ".github/workflows/live-db.yml")},
        "action": env.get("ACTION", ""), "migrations": env.get("GROUP", "")}
def refuse(reason):
    json.dump({**base, "ok": False, "reason": reason}, open(env["OUT"], "w"), indent=1)
    print(f"::error::production attestation: {reason}")
    sys.exit(1)
lines = env["RAW"].splitlines()
meta = [l.split("|") for l in lines if l.startswith("meta|")]
if env["RC"] != "0" or len(meta) != 1:
    last = (lines[-1] if lines else "no answer")[:200]
    refuse("release_meta.applied could not be read in one read-only transaction (production has no list yet, or this is not "
           f"production): {re.sub(r'postgres(ql)?://[^ ]*', '<address>', last)}")
_, ro, iso, read_at, no_staging_marker = meta[0]
if no_staging_marker != "true":
    refuse("the staging marker is present: this is not production")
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
print(f"PRODUCTION ATTESTATION: production={stage or 'none'} contiguous={'yes' if not gaps else 'NO'} applied={len(names)} "
      f"applied_sha256={a['applied_sha256']} read_at={read_at} run_id={base['run_id']} run_number={base['run_number']}"
      + (f" gaps={' '.join(gaps)}" if gaps else "") + (f" unknown={' '.join(unknown)}" if unknown else ""))
PY
