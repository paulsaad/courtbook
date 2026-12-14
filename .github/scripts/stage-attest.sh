#!/usr/bin/env bash
# Stage attestation (Paul, 10 Dec night): the staging database's migration stage, READ FROM THE DATABASE, never
# inferred from a workflow's success. Run at the end of every staging-db run that reached the database, whatever
# happened before it (if: always()), and on its own by the read-only action stage_attest.
#   stage-attest.sh <database url> <out.json>
# One read-only transaction (explicit: the pooler does not keep a session SET) reads staging_meta.applied and writes:
#   stage           the highest migration number recorded as applied (e.g. 0135), or none
#   applied         every recorded name, in order; applied_md5 = md5 of "name:sha" lines (the exact set)
#   gaps            migration files of THIS branch numbered below the stage that are not recorded (a partial batch, a
#                   skipped number, an undo out of order); numbers in STAGE_RESERVED are not gaps
#   unknown_names   recorded names with no file on this branch (applied from another branch, or renamed)
#   contiguous      true only when there is no gap
#   read_at         the database's clock; run, run_id, action, sha from the workflow
# A migration that committed before a later step failed IS in staging_meta.applied (it is written in the migration's
# own transaction), so the attestation shows it even though the run failed. An undo deletes its row in the undo's own
# transaction, so a failed undo that did not commit leaves the row: the attestation shows that too.
set -uo pipefail
db=${1:?database url}; out=${2:?out.json}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); root=$(cd "$here/../.." && pwd)
reserved=${STAGE_RESERVED:-}   # numbers deliberately never applied (none today: missing numbers simply have no file)
rows=$(psql "$db" -X -q -At -F '|' -v ON_ERROR_STOP=1 <<'SQL' 2>&1
start transaction isolation level repeatable read, read only;
select 'marker', (to_regclass('staging_meta.applied') is not null)::text;
select 'read_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
select 'ro', current_setting('transaction_read_only');
SQL
) || { echo "::error::stage attestation: the database could not be read ($(echo "$rows" | tail -1 | cut -c1-200))"; exit 1; }
echo "$rows" | grep -q '^marker|true$' || { echo "::error::stage attestation: staging_meta.applied does not exist: not the staging database, or never initialised"; exit 1; }
echo "$rows" | grep -q '^ro|on$' || { echo "::error::stage attestation: the read was not read only"; exit 1; }
applied=$(psql "$db" -X -q -At -F '|' -v ON_ERROR_STOP=1 -c "start transaction isolation level repeatable read, read only" \
            -c "select name, coalesce(sha, '') from staging_meta.applied order by name collate \"C\"" -c "rollback" 2>&1) \
  || { echo "::error::stage attestation: staging_meta.applied could not be read"; exit 1; }
read_at=$(echo "$rows" | awk -F'|' '$1 == "read_at" { print $2 }')
APPLIED="$applied" RESERVED="$reserved" READ_AT="$read_at" ROOT="$root" OUT="$out" python3 -I - <<'PY'
import hashlib, json, os, re
lines = [l for l in os.environ["APPLIED"].splitlines() if l]
names = [l.split("|", 1)[0] for l in lines]
num = lambda n: n[:4] if re.match(r"^[0-9]{4}_", n) else None
files = sorted(f for f in os.listdir(os.path.join(os.environ["ROOT"], "supabase/migrations")) if re.match(r"^[0-9]{4}_.*\.sql$", f))
reserved = set(os.environ["RESERVED"].split())
nums = sorted({num(n) for n in names if num(n)})
stage = nums[-1] if nums else None
gaps = [f for f in files if stage and f[:4] <= stage and f not in names and f[:4] not in reserved]
unknown = [n for n in names if n not in files]
a = {"v": 1, "stage": stage, "contiguous": not gaps, "gaps": gaps, "unknown_names": unknown,
     "applied_count": len(names), "applied_md5": hashlib.md5("\n".join(lines).encode()).hexdigest(), "applied": names,
     "read_at": os.environ["READ_AT"], "run": os.environ.get("GITHUB_RUN_NUMBER", ""), "run_id": os.environ.get("GITHUB_RUN_ID", ""),
     "action": os.environ.get("ACTION", ""), "sha": os.environ.get("GITHUB_SHA", "")}
json.dump(a, open(os.environ["OUT"], "w"), indent=1)
print(f"STAGE ATTESTATION: staging={stage or 'none'} contiguous={'yes' if not gaps else 'NO'} applied={len(names)} "
      f"applied_md5={a['applied_md5']} read_at={a['read_at']}" + (f" gaps={' '.join(gaps)}" if gaps else "") +
      (f" unknown={' '.join(unknown)}" if unknown else ""))
PY
