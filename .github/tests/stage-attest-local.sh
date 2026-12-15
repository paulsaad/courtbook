#!/usr/bin/env bash
# Producer (stage-attest.sh v2) and gate (stage-attestation-check.mjs) agree, on a local throwaway database (Aux, 15 Dec).
#   PSQL_ADMIN="sudo -u postgres psql" bash .github/tests/stage-attest-local.sh <build ref>
# Builds staging_meta.applied from the build ref's migration names, attests it with the real producer, and decides with
# the real gate on that build's facts: genuine → proven; a gap, an unknown name, 0148, a non-staging database → refused.
set -uo pipefail
ref=${1:?build ref}; admin=${PSQL_ADMIN:-sudo -u postgres psql}; root=$(cd "$(dirname "$0")/../.." && pwd); cd "$root"
work=$(mktemp -d); chmod 1777 "$work"; trap 'rm -rf "$work"; $admin -X -q -d postgres -c "drop database if exists stage_att" >/dev/null 2>&1' EXIT
git ls-tree --name-only "$ref" supabase/migrations/ | sed 's#.*/##' | grep -E '^[0-9]{4}_.+\.sql$' > "$work/names"
mkdir -p "$work/tree/supabase/migrations"; while read -r n; do : > "$work/tree/supabase/migrations/$n"; done < "$work/names"
mkdir -p "$work/tree/.github/scripts"; cp .github/scripts/stage-attest.sh "$work/tree/.github/scripts/"; chmod -R a+rX "$work"
pass=0; fail=0
db() { $admin -X -q -v ON_ERROR_STOP=1 "$@"; }
setup() { # setup <sql after the full set>
  db -d postgres -c "drop database if exists stage_att" -c "create database stage_att" >/dev/null
  db -d stage_att -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz default now(), sha text)" >/dev/null
  sed "s/.*/insert into staging_meta.applied (name, sha) values ('&', 'abc1234');/" "$work/names" | db -d stage_att >/dev/null
  [ -n "${1:-}" ] && db -d stage_att -c "$1" >/dev/null; return 0; }
attest() { # attest <out>  (the producer, as the workflow runs it)
  sudo -u postgres env STAGE_PROJECT_REF=pwznauyioqykdwodwpvx GITHUB_RUN_ID=50100000009 GITHUB_SHA=$(git rev-parse "$ref") ACTION=check \
    bash "$work/tree/.github/scripts/stage-attest.sh" "postgresql:///stage_att?host=/var/run/postgresql" "$1" 2>&1 | tail -1; }
decide() { # decide <attestation.json>  → the gate's status, for this build's facts
  node --input-type=module -e '
    import { evaluate, namesDigest } from "'"$root"'/.github/scripts/stage-attestation-check.mjs";
    import { readFileSync } from "node:fs";
    const mig = readFileSync(process.argv[1], "utf8").split("\n").filter(Boolean), a = JSON.parse(readFileSync(process.argv[2], "utf8"));
    const run = (id) => ({ id: Number(id), repository: { full_name: "paulsaad/courtbook" }, path: ".github/workflows/staging-db.yml", event: "workflow_dispatch", head_branch: "int/pilot-26nov-staging", status: "completed", conclusion: "success", head_sha: a.sha });
    const rec = `staging=${mig.sort().at(-1).slice(0, 4)}\nstaging_applied_sha256=${namesDigest(mig)}\nstaging_confirmed_run=50100000009\nlive=0093\n`;
    const r = evaluate({ recordText: rec, build: { repo: "paulsaad/courtbook", migrations: mig, workflowBlob: "w" }, runs: [run(50100000009)], runInfo: { 50100000009: run(50100000009) },
      attestation: { 50100000009: a }, workflowBlob: { 50100000009: "w" } });
    console.log(r.status + (r.reasons.length ? ": " + r.reasons[0] : ""));' "$work/names" "$1"; }
case_() { local got; got=$(decide "$work/a.json" | cut -d: -f1); if [ "$got" = "$2" ]; then pass=$((pass+1)); echo "ok   $1 → $got"; else fail=$((fail+1)); echo "FAIL $1 → $got (want $2)"; fi; }
setup;                                                   attest "$work/a.json"; case_ "genuine: every migration of the build applied" proven
d1=$(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["applied_names_sha256"])' "$work/a.json")
d2=$(python3 -I scripts/release/stage-record.py digest - < "$work/names")
[ "$d1" = "$d2" ] && { pass=$((pass+1)); echo "ok   producer digest = stage-record.py digest of the build's names ($d1)"; } || { fail=$((fail+1)); echo "FAIL producer digest $d1 ≠ record digest $d2"; }
setup "delete from staging_meta.applied where name like '0140_%'"; attest "$work/a.json"; case_ "a gap (0140 not applied)" unverifiable
setup "insert into staging_meta.applied (name) values ('0150_extra.sql')"; attest "$work/a.json"; case_ "an applied name the build does not have" contradicted
setup "delete from staging_meta.applied where name like '0149_%'"; attest "$work/a.json"; case_ "the database at 0148" contradicted
db -d postgres -c "drop database if exists stage_att" -c "create database stage_att" >/dev/null
out=$(attest "$work/b.json"); if [ ! -s "$work/b.json" ] && echo "$out" | grep -q "^::error::stage attestation"; then pass=$((pass+1)); echo "ok   not a staging database: no attestation written"; else fail=$((fail+1)); echo "FAIL not a staging database: $out"; fi
echo "stage-attest-local: $pass ok, $fail failed"; [ "$fail" = 0 ]
