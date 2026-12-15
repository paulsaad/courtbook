#!/usr/bin/env bash
# The database-stage step of mobile-build.yml AND mobile-update.yml, run for real end to end (Aux, 15 Dec; review F1–F3).
# The real step text, the real stage-evidence-fetch.sh and the real stage-attestation-check.mjs run in a throwaway
# repository with a real history (frozen commit → build commit with record 4, plus commits a run may have executed
# instead); only `gh` is a stub serving fixture runs (with attempts) and attempt-named artifacts. A genuine attested 0149
# goes on; missing, failed, stale, contradicted or tampered evidence stops a real build or update (missing/stale only
# warns for a checks-only run, which builds nothing). Then the unit tests.
set -uo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
before=$(git -C "$root" status --porcelain 2>/dev/null; git -C "$root" diff 2>/dev/null | sha256sum)   # this test must never touch the real checkout
pass=0; fail=0
for wf in mobile-build.yml mobile-update.yml; do
  python3 - "$root/.github/workflows/$wf" > "$work/step-$wf.sh" <<'PY' || { echo "FAIL $wf: no attestation gate step"; exit 1; }
import sys, yaml
w = yaml.safe_load(open(sys.argv[1]))
st = next(s for s in w["jobs"]["database-stage"]["steps"] if "stage-attestation-check.mjs" in (s.get("run") or ""))
print(st["run"].replace("${{ github.repository }}", "paulsaad/courtbook"))
PY
done
R=.github/tests/website-stage-compat/deployed-stages.txt
repo=$work/repo; mkdir -p "$repo/supabase/migrations" "$repo/.github/workflows" "$repo/.github/scripts" "$repo/.github/tests/website-stage-compat"
for m in 0001_init.sql 0135_push_token_possession.sql 0136_club_roles.sql 0149_internal_helper_grants.sql; do echo "-- $m" > "$repo/supabase/migrations/$m"; done
# a staging-db.yml wired as STAGE-RECORD-090.md §2 asks (the gate requires the build's own workflow to be)
cat > "$repo/.github/workflows/staging-db.yml" <<'YML'
name: Staging database
jobs:
  staging:
    steps:
      - run: bash .github/scripts/stage-attest.sh "$DB" "$RUNNER_TEMP/stage-attestation.json"
      - uses: actions/upload-artifact@v4
        with:
          name: stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}
YML
cp "$root/.github/scripts/stage-evidence-fetch.sh" "$root/.github/scripts/stage-attestation-check.mjs" "$root/.github/scripts/stage-attest.sh" "$repo/.github/scripts/"
printf '# The migration stage each environment database is at.\nstaging=0135\nlive=0093\n' > "$repo/$R"
G() { git -C "$repo" -c user.name=t -c user.email=t@t "$@"; }
G init -q; G add -A; G commit -qm frozen; FROZEN=$(G rev-parse HEAD)
python3 -I "$root/scripts/release/stage-record.py" expected <(G show "$FROZEN:$R") "$repo/supabase/migrations" 50100000001 > "$work/rec4"; cp "$work/rec4" "$repo/$R"
G commit -qam "record 4"; BUILD=$(G rev-parse HEAD)
digest=$(ls "$repo/supabase/migrations" | python3 -I "$root/scripts/release/stage-record.py" digest -)
PROD=$(G rev-parse HEAD:.github/scripts/stage-attest.sh)
# commits a run could have executed instead of the reviewed revision (F1)
alt() { (cd "$repo" && git checkout -q --detach "$FROZEN" && eval "$1" && git -c user.name=t -c user.email=t@t commit -qam "$2" >/dev/null && git rev-parse HEAD && git checkout -q --detach "$BUILD") || echo ALT-FAILED; }
BADPROD=$(alt 'echo "# changed" >> .github/scripts/stage-attest.sh' bad-producer)
BADMIG=$(alt 'echo "-- changed" >> supabase/migrations/0149_internal_helper_grants.sql' bad-migration)
BADWF=$(alt 'echo "# changed" >> .github/workflows/staging-db.yml' bad-workflow)
UNWIRED=$(alt 'cp "'"$work"'/rec4" '"$R"' && sed -i "s/-\${{ github.run_attempt }}//" .github/workflows/staging-db.yml' unwired-build)
for c in "$BADPROD" "$BADMIG" "$BADWF" "$UNWIRED"; do [[ "$c" =~ ^[0-9a-f]{40}$ ]] || { echo "FAIL harness: a variant commit was not made ($c)"; exit 1; }; done
[ "$(G diff --name-only "$BADPROD" "$BUILD" | sort | tr '\n' ' ')" = ".github/scripts/stage-attest.sh $R " ] || { echo "FAIL harness: bad-producer commit differs unexpectedly"; exit 1; }
[ "$(G diff --name-only "$UNWIRED" "$BUILD")" = ".github/workflows/staging-db.yml" ] || { echo "FAIL harness: unwired build differs unexpectedly"; exit 1; }
! G show "$UNWIRED:.github/workflows/staging-db.yml" | grep -q 'run_attempt' || { echo "FAIL harness: unwired build still names the attempt"; exit 1; }
G checkout -q --detach "$BUILD"
# the gh stub: answers from $FIX (runs.json; run-<id>.json; att-<id>-<attempt>.json)
mkdir -p "$work/bin"; cat > "$work/bin/gh" <<'SH'
#!/usr/bin/env bash
[ -f "$FIX/offline" ] && exit 1
if [ "$1 $2" = "api --paginate" ]; then
  [ "$3" = "repos/paulsaad/courtbook/actions/workflows/staging-db.yml/runs?per_page=100" ] || exit 1
  python3 -I -c 'import json,sys; [print(json.dumps(r)) for r in json.load(open(sys.argv[1]))]' "$FIX/runs.json"; exit
fi
case "$1 $2" in
  "api repos/paulsaad/courtbook/actions/runs/"*) id=${2##*/}; [ -f "$FIX/run-$id.json" ] && cat "$FIX/run-$id.json" || exit 1;;
  "run download") n=${@: -3:1}; d=${@: -1}; [ "$(echo "$@" | grep -o -- '-n [^ ]*' | cut -d' ' -f2)" ] || exit 1
                  n=$(echo "$@" | sed -nE 's/.* -n ([^ ]+).*/\1/p'); [ -f "$FIX/$n.json" ] || exit 1; mkdir -p "$d"; cp "$FIX/$n.json" "$d/stage-attestation.json";;
  *) exit 1;;
esac
SH
chmod +x "$work/bin/gh"
fixture() { # fixture NAME [python edits over runs/att] → $work/fix-NAME (genuine: apply 50100000001 on FROZEN, check 50100000009 on BUILD)
  local f=$work/fix-$1; mkdir -p "$f"
  python3 -I - "$f" "$FROZEN" "$BUILD" "$digest" "$PROD" "${2:-}" <<'PY'
import json, sys, datetime
f, frozen, build, d, prod, edit = sys.argv[1:7]
now = datetime.datetime.now(datetime.timezone.utc); iso = lambda h: (now - datetime.timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%SZ")
mig = ["0001_init.sql", "0135_push_token_possession.sql", "0136_club_roles.sql", "0149_internal_helper_grants.sql"]
def run(i, sha, h): return {"id": int(i), "repository": {"full_name": "paulsaad/courtbook"}, "path": ".github/workflows/staging-db.yml", "event": "workflow_dispatch",
    "head_branch": "int/pilot-26nov-staging", "status": "completed", "conclusion": "success", "head_sha": sha, "run_attempt": 1, "run_started_at": iso(h + 0.1)}
def att(i, sha, h, attempt=1): return {"v": 2, "project_ref": "pwznauyioqykdwodwpvx", "stage": "0149", "contiguous": True, "gaps": [], "unknown_names": [],
    "applied_count": 4, "applied_names_sha256": d, "applied": list(mig), "read_at": iso(h), "run_id": i, "run_attempt": str(attempt), "sha": sha, "producer_blob": prod}
runs = {"50100000001": run("50100000001", frozen, 30), "50100000009": run("50100000009", build, 1)}
atts = {"stage-attestation-50100000001-1": att("50100000001", frozen, 30), "stage-attestation-50100000009-1": att("50100000009", build, 1)}
exec(edit)
json.dump(sorted(runs.values(), key=lambda r: -r["id"]), open(f"{f}/runs.json", "w"))
for i, r in runs.items(): json.dump(r, open(f"{f}/run-{i}.json", "w"))
for n, a in atts.items(): json.dump(a, open(f"{f}/{n}.json", "w"))
PY
  echo "$f"; }
case_() { # case_ NAME FIXDIR CHECKS_ONLY WANT_RC
  for wf in mobile-build.yml mobile-update.yml; do
    local rc; (cd "$repo" && PATH="$work/bin:$PATH" FIX="$2" RUNNER_TEMP="$(mktemp -d -p "$work")" CHECKS_ONLY=$3 GH_TOKEN= REPO=paulsaad/courtbook bash -e "$work/step-$wf.sh" >"$work/out" 2>&1); rc=$?
    why=$(grep -m1 -E '::error::|PROVEN' "$work/out" | cut -c1-150)
    if [ "$rc" = "$4" ]; then pass=$((pass+1)); echo "ok   $wf: $1"; [ "$wf" = mobile-build.yml ] && echo "       ↳ $why"; else fail=$((fail+1)); echo "FAIL $wf: $1 [got $rc want $4]"; sed 's/^/     /' "$work/out" | tail -5; fi
  done; }
C=50100000009; A=50100000001; AC="atts['stage-attestation-$C-1']"; RC="runs['$C']"
F=$(fixture genuine);                                      case_ "genuine attested 0149, real build: goes on" "$F" false 0
                                                           case_ "genuine attested 0149, checks_only: goes on" "$F" true 0
F=$(fixture rerun "$RC.update(run_attempt=2, run_started_at=iso(0.6)); atts['stage-attestation-$C-2']=att('$C', '$BUILD', 0.5, 2)")
                                                           case_ "genuine: check run re-run (attempt 2, own artifact): goes on" "$F" false 0
F=$(fixture noart "del $AC");                              case_ "no attestation artifact, real build: STOPS" "$F" false 1
                                                           case_ "no attestation artifact, checks_only: warns and goes on" "$F" true 0
F=$(fixture old "$RC.update(run_started_at=iso(30)); $AC['read_at']=iso(29.9); runs['$A'].update(run_started_at=iso(60)); atts['stage-attestation-$A-1']['read_at']=iso(59.9)")
                                                           case_ "attestation 30 h old, real build: STOPS" "$F" false 1
F=$(fixture failed "$RC['conclusion']='failure'");         case_ "latest staging-db run failed, real build: STOPS" "$F" false 1
F=$(fixture offline); touch "$F/offline";                  case_ "GitHub unreachable, real build: STOPS" "$F" false 1
F=$(fixture at148 "$AC.update(applied=$AC['applied'][:3], applied_count=3, stage='0136', applied_names_sha256=__import__('hashlib').sha256(''.join(n+chr(10) for n in sorted($AC['applied'][:3])).encode()).hexdigest())")
                                                           case_ "database below 0149 (declared honestly), real build: STOPS" "$F" false 1
                                                           case_ "the same, checks_only: STOPS too (contradicted)" "$F" true 1
F=$(fixture copied "atts['stage-attestation-$C-1']=dict(atts['stage-attestation-$A-1'])")
                                                           case_ "artifact copied from another run: STOPS" "$F" false 1
# F1
F=$(fixture f1p "$RC['head_sha']='$BADPROD'; $AC['sha']='$BADPROD'")
                                                           case_ "F1 run executed a modified stage-attest.sh: STOPS" "$F" false 1
                                                           case_ "F1 the same, checks_only: STOPS too" "$F" true 1
F=$(fixture f1m "runs['$A']['head_sha']='$BADMIG'; atts['stage-attestation-$A-1']['sha']='$BADMIG'")
                                                           case_ "F1 apply run executed other migration bytes: STOPS" "$F" false 1
F=$(fixture f1w "$RC['head_sha']='$BADWF'; $AC['sha']='$BADWF'")
                                                           case_ "F1 run executed a modified staging-db.yml: STOPS" "$F" false 1
F=$(fixture f1b "$AC['producer_blob']='f'*40");            case_ "F1 attestation names another producer: STOPS" "$F" false 1
F=$(fixture f1u); G checkout -q --detach "$UNWIRED";       case_ "F1 build's staging-db.yml uploads without the attempt: STOPS" "$F" true 1
G checkout -q --detach "$BUILD"
# F2
F=$(fixture f2a "$AC['applied']=[$AC['applied'][0], $AC['applied'][1], '0136_club_roles_v2.sql', $AC['applied'][3]]")
                                                           case_ "F2 applied altered, digest and count unchanged: STOPS" "$F" true 1
F=$(fixture f2d "$AC['applied']=[$AC['applied'][0], $AC['applied'][1], $AC['applied'][1], $AC['applied'][3]]")
                                                           case_ "F2 applied with a duplicate, digest and count unchanged: STOPS" "$F" true 1
# F3
F=$(fixture f3s "$RC.update(run_attempt=2, run_started_at=iso(0.6))")
                                                           case_ "F3 run at attempt 2, only attempt 1's artifact, real build: STOPS" "$F" false 1
F=$(fixture f3r "$RC.update(run_attempt=2, run_started_at=iso(0.6)); atts['stage-attestation-$C-2']=dict($AC)")
                                                           case_ "F3 attempt 1's attestation relabelled as attempt 2: STOPS" "$F" true 1
F=$(fixture f3c "$RC.update(run_attempt=2, conclusion='cancelled')")
                                                           case_ "F3 attempt 2 interrupted (cancelled), real build: STOPS" "$F" false 1
F=$(fixture f3p "$RC.update(run_attempt=2, status='in_progress', conclusion=None)")
                                                           case_ "F3 attempt 2 still running, real build: STOPS" "$F" false 1
F=$(fixture f3o "runs['40000000001']=run('40000000001', '$BADWF', 0.2); runs['40000000001']['run_attempt']=4; atts['stage-attestation-40000000001-4']=att('40000000001', '$BADWF', 0.1, 4)")
                                                           case_ "F3 an old run re-run today on an old revision: STOPS" "$F" true 1
# the record in the build commit itself is wrong
sed -i "s/^staging_applied_sha256=.*/staging_applied_sha256=$(printf '0%.0s' $(seq 64))/" "$repo/$R"; G commit -qam bad-record
F=$(fixture badrec);                                       case_ "record digest not the build's, checks_only: STOPS" "$F" true 1
grep -v '^staging' "$work/rec4" > "$repo/$R"; echo "staging=0149" >> "$repo/$R"; G commit -qam old-form
                                                           case_ "old one-line record (staging=0149 only), real build: STOPS" "$F" false 1
[ "$before" = "$(git -C "$root" status --porcelain 2>/dev/null; git -C "$root" diff 2>/dev/null | sha256sum)" ] || { echo "FAIL the real checkout changed during the test"; fail=$((fail+1)); }
echo "stage-policy: $pass ok, $fail failed"
node --test "$root/.github/tests/stage-attestation-check.test.mjs" >"$work/unit" 2>&1; u=$?; grep -E "^# (pass|fail)" "$work/unit" | tr '\n' ' '; echo
[ "$fail" = 0 ] && [ "$u" = 0 ]
