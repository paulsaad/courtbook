#!/usr/bin/env bash
# The database-stage step of mobile-build.yml AND mobile-update.yml, run for real end to end (Aux, 15 Dec; the 11 Dec
# version stubbed the checker). The real step text, the real stage-evidence-fetch.sh and the real
# stage-attestation-check.mjs run in a throwaway repository; only `gh` is a stub serving fixture runs, artifacts and
# workflow blobs. A genuine attested 0149 goes on; missing, failed, stale, contradicted or tampered evidence stops a
# real build or update (missing/stale only warns for a checks-only run, which builds nothing). Then the unit tests.
set -uo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
pass=0; fail=0
for wf in mobile-build.yml mobile-update.yml; do
  python3 - "$root/.github/workflows/$wf" > "$work/step-$wf.sh" <<'PY' || { echo "FAIL $wf: no attestation gate step"; exit 1; }
import sys, yaml
w = yaml.safe_load(open(sys.argv[1]))
st = next(s for s in w["jobs"]["database-stage"]["steps"] if "stage-attestation-check.mjs" in (s.get("run") or ""))
print(st["run"].replace("${{ github.repository }}", "paulsaad/courtbook"))
PY
done
# a tiny repository standing in for the build commit
repo=$work/repo; mkdir -p "$repo/supabase/migrations" "$repo/.github/workflows" "$repo/.github/scripts" "$repo/.github/tests/website-stage-compat"
for m in 0001_init.sql 0135_push_token_possession.sql 0136_club_roles.sql 0149_internal_helper_grants.sql; do echo "-- $m" > "$repo/supabase/migrations/$m"; done
echo "name: Staging database" > "$repo/.github/workflows/staging-db.yml"
cp "$root/.github/scripts/stage-evidence-fetch.sh" "$root/.github/scripts/stage-attestation-check.mjs" "$repo/.github/scripts/"
printf '# The migration stage each environment database is at.\nstaging=0135\nlive=0093\n' > "$work/frozen-record.txt"
digest=$(ls "$repo/supabase/migrations" | python3 -I "$root/scripts/release/stage-record.py" digest -)
python3 -I "$root/scripts/release/stage-record.py" expected "$work/frozen-record.txt" "$repo/supabase/migrations" 50100000001 > "$repo/.github/tests/website-stage-compat/deployed-stages.txt"
( cd "$repo" && git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm build )
blob=$(git -C "$repo" rev-parse HEAD:.github/workflows/staging-db.yml); sha=$(printf 'b%.0s' $(seq 40))
# the gh stub: answers from $FIX
mkdir -p "$work/bin"; cat > "$work/bin/gh" <<'SH'
#!/usr/bin/env bash
[ -f "$FIX/offline" ] && exit 1
case "$1 $2" in
  "api repos/paulsaad/courtbook/actions/workflows/staging-db.yml/runs?per_page=10") cat "$FIX/runs.json";;
  "api repos/paulsaad/courtbook/actions/runs/"*) id=${2##*/}; [ -f "$FIX/run-$id.json" ] && cat "$FIX/run-$id.json" || exit 1;;
  "api repos/paulsaad/courtbook/contents/"*) ref=${2##*ref=}; [ -f "$FIX/blob-$ref" ] && cat "$FIX/blob-$ref" || exit 1;;
  "run download") id=$3; d=${@: -1}; [ -f "$FIX/att-$id.json" ] || exit 1; mkdir -p "$d"; cp "$FIX/att-$id.json" "$d/stage-attestation.json";;
  *) exit 1;;
esac
SH
chmod +x "$work/bin/gh"
fixture() { # fixture NAME  → $work/fix-NAME with the genuine evidence (apply run 50100000001, check run 50100000009)
  local f=$work/fix-$1; mkdir -p "$f"; echo "$blob" > "$f/blob-$sha"
  python3 -I - "$f" "$sha" "$digest" <<'PY'
import json, sys, datetime
f, sha, d = sys.argv[1:4]
now = datetime.datetime.now(datetime.timezone.utc)
run = lambda i: {"id": int(i), "repository": {"full_name": "paulsaad/courtbook"}, "path": ".github/workflows/staging-db.yml", "event": "workflow_dispatch",
                 "head_branch": "int/pilot-26nov-staging", "status": "completed", "conclusion": "success", "head_sha": sha}
mig = ["0001_init.sql", "0135_push_token_possession.sql", "0136_club_roles.sql", "0149_internal_helper_grants.sql"]
att = lambda i, h: {"v": 2, "project_ref": "pwznauyioqykdwodwpvx", "stage": "0149", "contiguous": True, "gaps": [], "unknown_names": [], "applied_count": 4,
                    "applied_names_sha256": d, "applied": mig, "read_at": (now - datetime.timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%SZ"), "run_id": i, "sha": sha}
json.dump([run("50100000009"), run("50100000001")], open(f"{f}/runs.json", "w"))
for i, h in (("50100000001", 30), ("50100000009", 1)):
    json.dump(run(i), open(f"{f}/run-{i}.json", "w")); json.dump(att(i, h), open(f"{f}/att-{i}.json", "w"))
PY
  echo "$f"; }
edit() { python3 -I -c "import json,sys; p=sys.argv[1]; d=json.load(open(p)); exec(sys.argv[2]); json.dump(d, open(p,'w'))" "$1" "$2"; }
case_() { # case_ NAME FIXDIR CHECKS_ONLY WANT_RC
  for wf in mobile-build.yml mobile-update.yml; do
    local rc; (cd "$repo" && PATH="$work/bin:$PATH" FIX="$2" RUNNER_TEMP="$(mktemp -d -p "$work")" CHECKS_ONLY=$3 GH_TOKEN=x REPO=paulsaad/courtbook bash -e "$work/step-$wf.sh" >"$work/out" 2>&1); rc=$?
    if [ "$rc" = "$4" ]; then pass=$((pass+1)); echo "ok   $wf: $1"; else fail=$((fail+1)); echo "FAIL $wf: $1 [got $rc want $4]"; sed 's/^/     /' "$work/out" | tail -5; fi
  done; }
F=$(fixture genuine);              case_ "genuine attested 0149, real build: goes on" "$F" false 0
                                   case_ "genuine attested 0149, checks_only: goes on" "$F" true 0
F=$(fixture noart); rm "$F/att-50100000009.json"
                                   case_ "no attestation artifact, real build: STOPS" "$F" false 1
                                   case_ "no attestation artifact, checks_only: warns and goes on" "$F" true 0
F=$(fixture old); edit "$F/att-50100000009.json" 'd["read_at"]="2026-01-01T00:00:00Z"'
                                   case_ "attestation 1 year old, real build: STOPS" "$F" false 1
F=$(fixture failed); edit "$F/run-50100000009.json" 'd["conclusion"]="failure"'
                                   case_ "latest staging-db run failed, real build: STOPS" "$F" false 1
F=$(fixture offline); touch "$F/offline"
                                   case_ "GitHub unreachable, real build: STOPS" "$F" false 1
F=$(fixture at148); edit "$F/att-50100000009.json" 'd["stage"]="0148"'
                                   case_ "database at 0148, real build: STOPS" "$F" false 1
                                   case_ "database at 0148, checks_only: STOPS too (contradicted)" "$F" true 1
F=$(fixture tamper); echo "$(printf 'e%.0s' $(seq 40))" > "$F/blob-$sha"
                                   case_ "attestation written by a modified staging-db.yml: STOPS" "$F" false 1
                                   case_ "the same, checks_only: STOPS too" "$F" true 1
F=$(fixture copied); cp "$F/att-50100000001.json" "$F/att-50100000009.json"
                                   case_ "artifact copied from another run: STOPS" "$F" false 1
F=$(fixture set); edit "$F/att-50100000009.json" 'd["applied_names_sha256"]="c"*64'
                                   case_ "database has another applied set: STOPS" "$F" false 1
# the record in the build commit itself is wrong: rebuild the repository commit with a bad record
cp "$repo/.github/tests/website-stage-compat/deployed-stages.txt" "$work/good-record"
sed -i "s/^staging_applied_sha256=.*/staging_applied_sha256=$(printf '0%.0s' $(seq 64))/" "$repo/.github/tests/website-stage-compat/deployed-stages.txt"
( cd "$repo" && git -c user.name=t -c user.email=t@t commit -qam bad-record )
F=$(fixture badrec);               case_ "record digest not the build's, checks_only: STOPS" "$F" true 1
grep -v '^staging_' "$work/good-record" > "$repo/.github/tests/website-stage-compat/deployed-stages.txt"; echo "staging=0149" >> "$repo/.github/tests/website-stage-compat/deployed-stages.txt"
( cd "$repo" && git -c user.name=t -c user.email=t@t commit -qam old-form )
                                   case_ "old one-line record (staging=0149 only), real build: STOPS" "$F" false 1
echo "stage-policy: $pass ok, $fail failed"
node --test "$root/.github/tests/stage-attestation-check.test.mjs" >"$work/unit" 2>&1; u=$?; grep -E "^# (pass|fail)" "$work/unit" | tr '\n' ' '; echo
[ "$fail" = 0 ] && [ "$u" = 0 ]
