#!/usr/bin/env bash
# Stage attestation, format v2 (Aux, 15 Dec; v1 was Main's #412). The staging database's migration stage READ FROM THE
# DATABASE, never inferred from a workflow's success. For staging-db.yml (Main wires it): run at the end of EVERY run
# that passed the endpoint/CA gates and connected (if: always()), and by the read-only check action.
#   STAGE_PROJECT_REF=<ref the run's endpoint gate verified> stage-attest.sh <database url> <out.json>
# Writes (docs/release/090/STAGE-RECORD-090.md):
#   v 2; project_ref; stage (highest applied number or null); contiguous; gaps (branch files numbered at or below the
#   stage that are not applied); unknown_names (applied names with no file on this branch); applied_count; applied
#   (names); applied_names_sha256 = sha256 of the applied names sorted bytewise, each followed by "\n" (the build gate
#   recomputes the same value from the build commit's migration file names); read_at (the database's clock, UTC);
#   run_id, run_attempt, sha (full), action, workflow_ref from the workflow; producer_blob = the git blob id of this very
#   file as it ran (review F1: the build gate requires the build's own stage-attest.sh blob).
# The workflow uploads it as artifact stage-attestation-${{ github.run_id }}-${{ github.run_attempt }} (review F3: one
# per attempt; the gate reads only the run's current attempt and requires run_attempt to match).
# Read only: one repeatable-read, read-only transaction (the pooler ignores session settings, so it is explicit).
set -uo pipefail
db=${1:?database url}; out=${2:?out.json}; ref=${STAGE_PROJECT_REF:?the project ref the endpoint gate verified}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); root=$(cd "$here/../.." && pwd); self="$here/$(basename "${BASH_SOURCE[0]}")"
[[ "${GITHUB_RUN_ATTEMPT:-}" =~ ^[1-9][0-9]*$ ]] || { echo "::error::stage attestation: GITHUB_RUN_ATTEMPT is not set"; exit 1; }
rows=$(psql "$db" -X -q -At -F '|' -v ON_ERROR_STOP=1 <<'SQL' 2>&1
start transaction isolation level repeatable read, read only;
select 'marker', (to_regclass('staging_meta.applied') is not null)::text;
select 'ro', current_setting('transaction_read_only');
select 'read_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
select 'name', name from staging_meta.applied order by name collate "C";
rollback;
SQL
) || { echo "::error::stage attestation: the database could not be read ($(echo "$rows" | tail -1 | cut -c1-200))"; exit 1; }
echo "$rows" | grep -q '^marker|true$' || { echo "::error::stage attestation: staging_meta.applied does not exist: not the staging database, or never initialised"; exit 1; }
echo "$rows" | grep -q '^ro|on$' || { echo "::error::stage attestation: the read was not read only"; exit 1; }
ROWS="$rows" REF="$ref" ROOT="$root" OUT="$out" SELF="$self" python3 -I - <<'PY'
import hashlib, json, os, re
rows = os.environ["ROWS"].splitlines()
names = [r.split("|", 1)[1] for r in rows if r.startswith("name|")]
read_at = next(r.split("|", 1)[1] for r in rows if r.startswith("read_at|"))
files = sorted(f for f in os.listdir(os.path.join(os.environ["ROOT"], "supabase/migrations")) if re.fullmatch(r"[0-9]{4}_.+\.sql", f))
nums = sorted({n[:4] for n in names if re.match(r"^[0-9]{4}_", n)})
stage = nums[-1] if nums else None
gaps = [f for f in files if stage and f[:4] <= stage and f not in names]
unknown = [n for n in names if n not in files]
if len(set(names)) != len(names):
    raise SystemExit("::error::stage attestation: staging_meta.applied lists a name twice")
body = open(os.environ["SELF"], "rb").read()
producer_blob = hashlib.sha1(b"blob %d\0" % len(body) + body).hexdigest()
digest = hashlib.sha256("".join(f"{n}\n" for n in sorted(names, key=lambda s: s.encode())).encode()).hexdigest()
a = {"v": 2, "project_ref": os.environ["REF"], "stage": stage, "contiguous": not gaps, "gaps": gaps, "unknown_names": unknown,
     "applied_count": len(names), "applied_names_sha256": digest, "applied": names, "read_at": read_at,
     "run_id": os.environ.get("GITHUB_RUN_ID", ""), "run_attempt": os.environ.get("GITHUB_RUN_ATTEMPT", ""),
     "sha": os.environ.get("GITHUB_SHA", ""), "action": os.environ.get("ACTION", ""), "workflow_ref": os.environ.get("GITHUB_WORKFLOW_REF", ""), "producer_blob": producer_blob}
json.dump(a, open(os.environ["OUT"], "w"), indent=1)
print(f"STAGE ATTESTATION v2: project {a['project_ref']} staging={stage or 'none'} contiguous={'yes' if not gaps else 'NO'} "
      f"applied={len(names)} applied_names_sha256={digest} read_at={read_at}" + (f" gaps={' '.join(gaps)}" if gaps else "") +
      (f" unknown={' '.join(unknown)}" if unknown else ""))
PY
