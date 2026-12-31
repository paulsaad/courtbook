#!/usr/bin/env bash
# Producer and consumer agree (shared contract docs/release/STAGE-ATTESTATION-090.md), on a local throwaway database.
#   PSQL_ADMIN="sudo -u postgres psql" bash .github/tests/stage-attest-local.sh <build ref>
# Builds staging_meta.applied (name, sha) from the build ref's migration names, runs THE producer (Main's
# .github/scripts/stage-attest.sh, from <build ref>) as the workflow runs it, and decides with THE consumer
# (stage-attestation-check.mjs) on that build's facts: genuine → proven; a gap, an unknown name, 0148, a duplicate row,
# another database, a modified producer → refused. Main's .github/tests/stage-attestation.sh covers the producer alone.
set -uo pipefail
ref=${1:?build ref}; admin=${PSQL_ADMIN:-sudo -u postgres psql}; root=$(cd "$(dirname "$0")/../.." && pwd); cd "$root"
work=$(mktemp -d); chmod 1777 "$work"; trap 'rm -rf "$work"; $admin -X -q -d postgres -c "drop database if exists stage_att" >/dev/null 2>&1' EXIT
SHA=$(git rev-parse "$ref")
git ls-tree --name-only "$ref" supabase/migrations/ | sed 's#.*/##' | grep -E '^[0-9]{4}_.+\.sql$' > "$work/names"
mkdir -p "$work/tree/supabase/migrations" "$work/tree/.github/scripts" "$work/tree/.github/workflows"
while read -r n; do : > "$work/tree/supabase/migrations/$n"; done < "$work/names"
git show "$ref:.github/scripts/stage-attest.sh" > "$work/tree/.github/scripts/stage-attest.sh"
git show "$ref:.github/workflows/staging-db.yml" > "$work/tree/.github/workflows/staging-db.yml"
P_STAGE=$(git rev-parse "$ref:.github/scripts/stage-attest.sh"); P_WF=$(git rev-parse "$ref:.github/workflows/staging-db.yml")
[ "$(git hash-object "$work/tree/.github/scripts/stage-attest.sh")" = "$P_STAGE" ] || { echo "FAIL harness: producer copy differs"; exit 1; }
chmod -R a+rX "$work"
pass=0; fail=0
db() { $admin -X -q -v ON_ERROR_STOP=1 "$@"; }
setup() { # setup [sql after the full set]: every name of the build recorded, the release's rows with the build commit
  db -d postgres -c "drop database if exists stage_att" -c "create database stage_att" >/dev/null
  db -d stage_att -c "create schema staging_meta; create table staging_meta.applied (name text ${PK-primary key}, applied_at timestamptz default now(), sha text)" >/dev/null
  awk -v s="${SHA:0:7}" '{ printf "insert into staging_meta.applied (name, sha) values (%c%s%c, %c%s%c);\n", 39, $0, 39, 39, ($0 >= "0136" ? s : "a1b2c3d"), 39 }' "$work/names" | db -d stage_att >/dev/null
  [ -n "${1:-}" ] && db -d stage_att -c "$1" >/dev/null; return 0; }
attest() { # attest <out> [producer copy]  (THE producer, as staging-db.yml runs it)
  sudo -u postgres env REF=pwznauyioqykdwodwpvx GITHUB_RUN_ID=50100000009 GITHUB_RUN_ATTEMPT=2 GITHUB_RUN_NUMBER=431 GITHUB_SHA=$SHA ACTION=stage_attest \
    bash "${2:-$work/tree/.github/scripts/stage-attest.sh}" "postgresql:///stage_att?host=/var/run/postgresql" "$1" 2>&1 | tail -1; }
decide() { # decide <attestation.json> → THE consumer's status for this build's facts
  node --input-type=module -e '
    import { evaluate } from "'"$root"'/.github/scripts/stage-attestation-check.mjs";
    import { readFileSync } from "node:fs";
    const [names, file, pstage, pwf, sha] = process.argv.slice(1);
    const mig = readFileSync(names, "utf8").split("\n").filter(Boolean), a = JSON.parse(readFileSync(file, "utf8"));
    const run = { id: 50100000009, repository: { full_name: "paulsaad/courtbook" }, path: ".github/workflows/staging-db.yml", event: "workflow_dispatch", head_branch: "int/pilot-26nov-staging", status: "completed", conclusion: "success", head_sha: sha, run_attempt: 2, run_started_at: new Date(Date.now() - 60e3).toISOString().slice(0, 19) + "Z" };
    const rec = `staging=${mig.sort().at(-1).slice(0, 4)}\nstaging_attested_run_id=50100000009\nstaging_applied_sha256=${a.applied_sha256 ?? "0".repeat(64)}\nlive=0093\n`;
    const r = evaluate({ recordText: rec, build: { repo: "paulsaad/courtbook", migrations: mig, producer: { ".github/scripts/stage-attest.sh": pstage, ".github/workflows/staging-db.yml": pwf }, wiring: { producer: true, artifact: true } },
      runs: [run], runsMeta: { total_count: 1 }, runInfo: { 50100000009: run }, attestation: { 50100000009: a }, revDiff: { 50100000009: [] } });
    console.log(r.status + (r.reasons.length ? ": " + r.reasons[0] : ""));' "$work/names" "$1" "$P_STAGE" "$P_WF" "$SHA"; }
case_() { local got; got=$(decide "$work/a.json"); if [ "${got%%:*}" = "$2" ]; then pass=$((pass+1)); echo "ok   $1 → $got" | cut -c1-200; else fail=$((fail+1)); echo "FAIL $1 → $got (want $2)"; fi; }
setup; attest "$work/a.json"; case_ "genuine: every migration of the build recorded" proven
python3 -I - "$work/a.json" <<'PY' && { pass=$((pass+1)); echo "ok   the artifact's digest is recomputable from its pairs, and it names the producer as executed"; } || { fail=$((fail+1)); echo "FAIL digest/producer"; }
import hashlib, json, sys
a = json.load(open(sys.argv[1]))
assert a["applied_sha256"] == hashlib.sha256("".join(f"{n}|{s}\n" for n, s in a["applied_pairs"]).encode()).hexdigest()
assert a["ok"] is True and a["read_only"] == "on" and a["isolation"] == "repeatable read" and a["run_attempt"] == "2" and len(a["producer"]) == 2
PY
setup "delete from staging_meta.applied where name like '0140_%'"; attest "$work/a.json"; case_ "a gap (0140 not recorded)" contradicted
setup "insert into staging_meta.applied (name, sha) values ('0150_extra.sql', 'abc1234')"; attest "$work/a.json"; case_ "a recorded name the build does not have" contradicted
setup "delete from staging_meta.applied where name like '0149_%'"; attest "$work/a.json"; case_ "the database at 0148" contradicted
PK= setup "insert into staging_meta.applied (name, sha) values ('0140_first_owner.sql', 'abc1234')"; attest "$work/a.json"; case_ "a name recorded twice (a table without its key)" contradicted
db -d postgres -c "drop database if exists stage_att" -c "create database stage_att" >/dev/null; attest "$work/a.json"; case_ "not a staging database (the producer keeps ok false)" unverifiable
setup; cp "$work/tree/.github/scripts/stage-attest.sh" "$work/tree/.github/scripts/stage-attest-mod.sh"; echo "# modified" >> "$work/tree/.github/scripts/stage-attest-mod.sh"
cp "$work/tree/.github/scripts/stage-attest-mod.sh" "$work/tree/.github/scripts/stage-attest.sh.mod"; mv "$work/tree/.github/scripts/stage-attest.sh" "$work/tree/.github/scripts/stage-attest.sh.orig"; mv "$work/tree/.github/scripts/stage-attest.sh.mod" "$work/tree/.github/scripts/stage-attest.sh"
attest "$work/a.json"; case_ "a modified producer ran (it names its own blob)" contradicted
mv "$work/tree/.github/scripts/stage-attest.sh.orig" "$work/tree/.github/scripts/stage-attest.sh"
echo "stage-attest-local: $pass ok, $fail failed"; [ "$fail" = 0 ]
