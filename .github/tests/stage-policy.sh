#!/usr/bin/env bash
# The database-stage step of mobile-build.yml AND mobile-update.yml, run for real end to end (shared contract
# docs/release/STAGE-ATTESTATION-090.md §3). The real step text, the real stage-evidence-fetch.sh and the real
# stage-attestation-check.mjs run in a throwaway repository with a real history: the frozen commit (record 0135), the
# build commit (record 4), and commits a run may have executed instead (another producer, workflow or migration). The
# producer file is the tree's own (Main's, its real blob). Only `gh` is a stub: it serves the run history in pages
# with total_count, each run's detail, and attempt-named artifacts. Every case prints its deciding line; the test
# fails if the real checkout changes. Then the unit tests.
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
# staging-db.yml wired as the shared contract §1 wires it (the gate requires the build's own workflow to be)
cat > "$repo/.github/workflows/staging-db.yml" <<'YML'
name: Staging database
jobs:
  staging:
    steps:
      - run: rc=0; bash .github/scripts/stage-attest.sh "$DB" "$RUNNER_TEMP/stage-attestation.json" || rc=$?
      - uses: actions/upload-artifact@v4
        with:
          name: stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}
YML
cp "$root/.github/scripts/stage-evidence-fetch.sh" "$root/.github/scripts/stage-attestation-check.mjs" "$root/.github/scripts/stage-attest.sh" "$repo/.github/scripts/"
printf '# The migration stage each environment database is at.\nstaging=0135\nlive=0093\n' > "$repo/$R"
G() { git -C "$repo" -c user.name=t -c user.email=t@t "$@"; }
G init -q; G add -A; G commit -qm frozen; FROZEN=$(G rev-parse HEAD)
APPLY=50100000001; NAMED=50100000005
# the pairs the database would record: older rows from older commits, the release's rows from the frozen commit
DIGEST=$(python3 -I -c 'import hashlib,sys; f=sys.argv[1][:7]; p=[("0001_init.sql","1a2b3c4"),("0135_push_token_possession.sql","9f8e7d6"),("0136_club_roles.sql",f),("0149_internal_helper_grants.sql",f)]; print(hashlib.sha256("".join(f"{n}|{s}\n" for n,s in p).encode()).hexdigest())' "$FROZEN")
python3 -I "$root/scripts/release/stage-record.py" expected <(G show "$FROZEN:$R") "$repo/supabase/migrations" $NAMED "$DIGEST" > "$repo/$R"; G commit -qam "record 4"; BUILD=$(G rev-parse HEAD)
# the record Main's rehearsal writes with sed must be byte for byte the one stage-record.py writes
G show "$FROZEN:$R" | sed "s/^staging=0135$/staging=0149\nstaging_attested_run_id=$NAMED\nstaging_applied_sha256=$DIGEST/" | cmp -s - "$repo/$R" \
  || { echo "FAIL stage-record.py and Main's rehearsal write different records"; exit 1; }
echo "ok   record 4 from stage-record.py = record 4 from Main's rehearsal (byte for byte)"; pass=$((pass+1))
alt() { (cd "$repo" && git checkout -q --detach "$1" && eval "$2" && git -c user.name=t -c user.email=t@t commit -qam "$3" >/dev/null && git rev-parse HEAD && git checkout -q --detach "$BUILD") || echo ALT-FAILED; }
SR="python3 -I $root/scripts/release/stage-record.py"
BADPROD=$(alt "$FROZEN" 'echo "# changed" >> .github/scripts/stage-attest.sh' bad-producer)
BADMIG=$(alt "$FROZEN" 'echo "-- changed" >> supabase/migrations/0149_internal_helper_grants.sql' bad-migration)
BADWF=$(alt "$FROZEN" 'echo "# changed" >> .github/workflows/staging-db.yml' bad-workflow)
UNWIRED=$(alt "$BUILD" 'sed -i "s/-\${{ github.run_attempt }}//" .github/workflows/staging-db.yml' unwired-build)
B_APPLY=$(alt "$FROZEN" "$SR expected <(git show $FROZEN:$R) supabase/migrations $APPLY $DIGEST > $R.n && mv $R.n $R" build-naming-the-apply-run)
B_RUNNO=$(alt "$FROZEN" "sed -i 's/^staging=0135\$/staging=0149\nstaging_attested_run_id=431\nstaging_applied_sha256=$DIGEST/' $R" build-with-run-number)
B_BADDIG=$(alt "$FROZEN" "$SR expected <(git show $FROZEN:$R) supabase/migrations $NAMED $(printf '0%.0s' $(seq 64)) > $R.n && mv $R.n $R" build-bad-digest)
B_OLDFORM=$(alt "$FROZEN" "sed -i 's/^staging=0135\$/staging=0149/' $R" build-old-one-line)
for c in "$BADPROD" "$BADMIG" "$BADWF" "$UNWIRED" "$B_APPLY" "$B_RUNNO" "$B_BADDIG" "$B_OLDFORM"; do [[ "$c" =~ ^[0-9a-f]{40}$ ]] || { echo "FAIL harness: a variant commit was not made ($c)"; exit 1; }; done
[ "$(G diff --name-only "$BADPROD" "$BUILD" | sort | tr '\n' ' ')" = ".github/scripts/stage-attest.sh $R " ] || { echo "FAIL harness: bad-producer commit differs unexpectedly"; exit 1; }
[ "$(G diff --name-only "$UNWIRED" "$BUILD")" = ".github/workflows/staging-db.yml" ] || { echo "FAIL harness: unwired build differs unexpectedly"; exit 1; }
[ "$(G diff --name-only "$B_APPLY" "$BUILD")" = "$R" ] && G show "$B_APPLY:$R" | grep -qx "staging_attested_run_id=$APPLY" || { echo "FAIL harness: build naming the apply run is wrong"; exit 1; }
G show "$B_RUNNO:$R" | grep -qx "staging_attested_run_id=431" && ! G show "$B_OLDFORM:$R" | grep -q "^staging_" || { echo "FAIL harness: record variants are wrong"; exit 1; }
G checkout -q --detach "$BUILD"
P_STAGE=$(G rev-parse "$BUILD:.github/scripts/stage-attest.sh"); P_WF=$(G rev-parse "$BUILD:.github/workflows/staging-db.yml")
# the gh stub: answers from $FIX
mkdir -p "$work/bin"; cat > "$work/bin/gh" <<'SH'
#!/usr/bin/env bash
[ -f "$FIX/offline" ] && exit 1
if [ "$1 $2" = "api --paginate" ]; then
  [ "$3" = "repos/paulsaad/courtbook/actions/workflows/staging-db.yml/runs?per_page=100" ] || exit 1
  if [ -f "$FIX/history-fails" ]; then head -1 "$FIX/pages.json"; exit 1; fi
  cat "$FIX/pages.json"; exit 0
fi
case "$1 $2" in
  "api repos/paulsaad/courtbook/actions/runs/"*) id=${2##*/}; [ -f "$FIX/run-$id.json" ] && cat "$FIX/run-$id.json" || exit 1;;
  "run download") n=$(echo "$@" | sed -nE 's/.* -n ([^ ]+).*/\1/p'); d=${@: -1}; [ -f "$FIX/$n.json" ] || exit 1; mkdir -p "$d"; cp "$FIX/$n.json" "$d/stage-attestation.json";;
  *) exit 1;;
esac
SH
chmod +x "$work/bin/gh"
fixture() { # fixture NAME [python edits] → $work/fix-NAME. Genuine: APPLY 0149 (red) on FROZEN 30 h ago, NAMED stage_attest on FROZEN 1 h ago
  local f=$work/fix-$1; mkdir -p "$f"
  python3 -I - "$f" "$FROZEN" "$BUILD" "$P_STAGE" "$P_WF" "${2:-}" <<'PY'
import json, sys, datetime, hashlib
f, frozen, build, pstage, pwf, edit = sys.argv[1:7]
now = datetime.datetime.now(datetime.timezone.utc); iso = lambda h: (now - datetime.timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%SZ")
pairs = [["0001_init.sql", "1a2b3c4"], ["0135_push_token_possession.sql", "9f8e7d6"], ["0136_club_roles.sql", frozen[:7]], ["0149_internal_helper_grants.sql", frozen[:7]]]
dig = lambda p: hashlib.sha256("".join(f"{n}|{s}\n" for n, s in p).encode()).hexdigest()
def run(i, sha, h, **kw): return {"id": int(i), "repository": {"full_name": "paulsaad/courtbook"}, "path": ".github/workflows/staging-db.yml", "event": "workflow_dispatch",
    "head_branch": "int/pilot-26nov-staging", "status": "completed", "conclusion": "success", "head_sha": sha, "run_attempt": 1, "run_started_at": iso(h + 0.1), **kw}
def att(i, sha, h, attempt=1, p=None, **kw):
    p = pairs if p is None else p
    return {"v": 2, "ok": True, "read_only": "on", "isolation": "repeatable read", "project_ref": "pwznauyioqykdwodwpvx", "stage": max(n for n, _ in p)[:4] if p else None,
            "contiguous": True, "gaps": [], "unknown_names": [], "applied_count": len(p), "applied_sha256": dig(p), "applied": [n for n, _ in p],
            "applied_pairs": [list(x) for x in p], "read_at": iso(h), "run_id": str(i), "run_attempt": str(attempt), "run_number": "431", "sha": sha,
            "producer": {".github/scripts/stage-attest.sh": pstage, ".github/workflows/staging-db.yml": pwf}, "action": "stage_attest", **kw}
runs = {"50100000001": run("50100000001", frozen, 30, conclusion="failure"), "50100000005": run("50100000005", frozen, 1)}
atts = {"stage-attestation-50100000001-1": att("50100000001", frozen, 29.9), "stage-attestation-50100000005-1": att("50100000005", frozen, 0.9)}
detail = {}            # run id -> fields that differ in the run's detail from its history entry
page_size, total_extra, drop_pages = 100, 0, 0
exec(edit)
listed = sorted(runs.values(), key=lambda r: -r["id"])
pages = [listed[i:i + page_size] for i in range(0, len(listed), page_size)] or [[]]
with open(f"{f}/pages.json", "w") as fh:
    for pg in pages[:len(pages) - drop_pages]: fh.write(json.dumps({"total_count": len(listed) + total_extra, "workflow_runs": pg}) + "\n")
for i, r in runs.items(): json.dump({**r, **detail.get(i, {})}, open(f"{f}/run-{i}.json", "w"))
for n, a in atts.items(): json.dump(a, open(f"{f}/{n}.json", "w"))
PY
  echo "$f"; }
case_() { # case_ NAME FIXDIR CHECKS_ONLY WANT_RC [commit to build]
  G checkout -q --detach "${5:-$BUILD}"
  for wf in mobile-build.yml mobile-update.yml; do
    local rc; (cd "$repo" && PATH="$work/bin:$PATH" FIX="$2" RUNNER_TEMP="$(mktemp -d -p "$work")" CHECKS_ONLY=$3 GH_TOKEN= REPO=paulsaad/courtbook bash -e "$work/step-$wf.sh" >"$work/out" 2>&1); rc=$?
    why=$(grep -m1 -E '::error::|PROVEN' "$work/out" | cut -c1-170)
    if [ "$rc" = "$4" ]; then pass=$((pass+1)); echo "ok   $wf: $1"; [ "$wf" = mobile-build.yml ] && echo "       ↳ $why";
    else fail=$((fail+1)); echo "FAIL $wf: $1 [got $rc want $4]"; sed 's/^/     /' "$work/out" | tail -6; fi
  done
  G checkout -q --detach "$BUILD"; }
A=50100000001; N=50100000005; L=50100000009; OLD=50000000001
NA="atts['stage-attestation-$N-1']"; RN="runs['$N']"
# --- genuine: goes on
F=$(fixture genuine);                                       case_ "genuine: named stage_attest run (latest), red 0149 apply run before it" "$F" false 0
                                                            case_ "genuine, checks_only" "$F" true 0
F=$(fixture red "del runs['$N'], atts['stage-attestation-$N-1']; runs['$A']['run_started_at']=iso(1.1); atts['stage-attestation-$A-1']['read_at']=iso(1)")
                                                            case_ "decision 8: the record names the red 0149 apply run (completed, ok true)" "$F" false 0 "$B_APPLY"
F=$(fixture later "runs['$L']=run('$L', '$BUILD', 0.5, conclusion='failure'); atts['stage-attestation-$L-1']=att('$L', '$BUILD', 0.4)")
                                                            case_ "a later run on the build commit (red after its read), same set" "$F" false 0
F=$(fixture rerun "$RN.update(run_attempt=2, run_started_at=iso(0.6)); atts['stage-attestation-$N-2']=att('$N', '$FROZEN', 0.5, 2)")
                                                            case_ "the named run re-run (attempt 2, its own artifact)" "$F" false 0
F=$(fixture oldok "runs['$OLD']=run('$OLD', '$BUILD', 0.3, run_attempt=3); atts['stage-attestation-$OLD-3']=att('$OLD', '$BUILD', 0.2, 3)")
                                                            case_ "an OLD run re-run today on the build commit with its own good artifact" "$F" false 0
F=$(fixture pages "page_size = 1");                         case_ "history over several pages (1 run per page), all read" "$F" false 0
# --- missing, failed, stale or in progress: a real build stops; checks_only warns
F=$(fixture noart "del $NA");                               case_ "no artifact for the named run, real build: STOPS" "$F" false 1
                                                            case_ "the same, checks_only: warns, builds nothing" "$F" true 0
F=$(fixture okfalse "$NA.update(ok=False, reason='server certificate verify failed'); $RN['conclusion']='failure'")
                                                            case_ "the named run's read failed (ok false): STOPS" "$F" false 1
F=$(fixture stale "$RN['run_started_at']=iso(30.1); $NA['read_at']=iso(30); runs['$A']['run_started_at']=iso(60); atts['stage-attestation-$A-1']['read_at']=iso(59.9)")
                                                            case_ "the latest attestation is 30 h old: STOPS" "$F" false 1
F=$(fixture busy "runs['$L']=run('$L', '$BUILD', 0.1, status='in_progress', conclusion=None)")
                                                            case_ "a staging-db run in progress: STOPS" "$F" false 1
F=$(fixture offline); touch "$F/offline";                   case_ "GitHub unreachable: STOPS" "$F" false 1
# --- incomplete history or inconsistent metadata: fails closed
F=$(fixture lostpage "page_size = 1; drop_pages = 1");      case_ "H: a page of the history missing (read < total_count): STOPS" "$F" false 1
F=$(fixture count "total_extra = 5");                       case_ "H: GitHub counts more runs than were read: STOPS" "$F" false 1
F=$(fixture histfail); touch "$F/history-fails";            case_ "H: the history read failed part way: STOPS" "$F" false 1
F=$(fixture detailsha "detail['$N'] = {'head_sha': '$BADWF'}")
                                                            case_ "H: the named run's detail names another commit than its history entry: STOPS" "$F" true 1
F=$(fixture detailatt "detail['$N'] = {'run_attempt': 2}")
                                                            case_ "H: the named run was re-run while being read: STOPS" "$F" false 1
F=$(fixture nocommit "$RN['head_sha']='e'*40; $NA['sha']='e'*40")
                                                            case_ "H: the named run's commit cannot be fetched: STOPS" "$F" false 1
# --- contradicted: stops checks_only too
F=$(fixture at0136 "atts['stage-attestation-$N-1']=att('$N', '$FROZEN', 0.9, p=pairs[:3])")
                                                            case_ "the database at 0136 (declared honestly): STOPS" "$F" true 1
F=$(fixture f1p "$RN['head_sha']='$BADPROD'; $NA['sha']='$BADPROD'")
                                                            case_ "F1 the named run executed another stage-attest.sh: STOPS" "$F" true 1
F=$(fixture f1m "runs['$A']['head_sha']='$BADMIG'; atts['stage-attestation-$A-1']['sha']='$BADMIG'; del runs['$N'], atts['stage-attestation-$N-1']; runs['$A']['run_started_at']=iso(1.1); atts['stage-attestation-$A-1']['read_at']=iso(1)")
                                                            case_ "F1 the named red apply run executed other migration bytes: STOPS" "$F" false 1 "$B_APPLY"
F=$(fixture f1w "$RN['head_sha']='$BADWF'; $NA['sha']='$BADWF'")
                                                            case_ "F1 the named run executed another staging-db.yml: STOPS" "$F" false 1
F=$(fixture f1b "$NA['producer']['.github/scripts/stage-attest.sh']='f'*40")
                                                            case_ "F1 the attestation names another producer as executed: STOPS" "$F" false 1
F=$(fixture unwired);                                       case_ "F1 the build's staging-db.yml keeps the artifact without the attempt: STOPS" "$F" true 1 "$UNWIRED"
F=$(fixture f2a "$NA['applied_pairs'][2]=['0136_club_roles_v2.sql', '$FROZEN'[:7]]; $NA['applied'][2]='0136_club_roles_v2.sql'")
                                                            case_ "F2 a pair altered, declared digest and count unchanged: STOPS" "$F" true 1
F=$(fixture f2d "$NA['applied_pairs'][1]=list($NA['applied_pairs'][0]); $NA['applied'][1]=$NA['applied'][0]")
                                                            case_ "F2 a duplicate pair, declared digest and count unchanged: STOPS" "$F" true 1
F=$(fixture f3s "$RN.update(run_attempt=2, run_started_at=iso(0.6))")
                                                            case_ "F3 run at attempt 2, only attempt 1's artifact: STOPS" "$F" false 1
F=$(fixture f3r "$RN.update(run_attempt=2, run_started_at=iso(0.6)); atts['stage-attestation-$N-2']=dict($NA)")
                                                            case_ "F3 attempt 1's attestation relabelled as attempt 2: STOPS" "$F" true 1
F=$(fixture f3c "$RN.update(run_attempt=2, conclusion='cancelled', run_started_at=iso(0.6))")
                                                            case_ "F3 attempt 2 interrupted (cancelled), no artifact of its own: STOPS" "$F" false 1
# --- older reruns cannot bypass the latest evidence
F=$(fixture oldbad "runs['$OLD']=run('$OLD', '$BADWF', 0.3, run_attempt=2); atts['stage-attestation-$OLD-2']=att('$OLD', '$BADWF', 0.2, 2)")
                                                            case_ "rerun: an OLD run re-run today on an old revision becomes the latest: STOPS" "$F" true 1
F=$(fixture oldnoart "runs['$OLD']=run('$OLD', '$BUILD', 0.3, run_attempt=2)")
                                                            case_ "rerun: an OLD run re-run today with no artifact for that attempt: STOPS" "$F" false 1
F=$(fixture newnoart "runs['$L']=run('$L', '$BUILD', 0.6); runs['$OLD']=run('$OLD', '$BUILD', 0.3, run_attempt=2); atts['stage-attestation-$OLD-2']=att('$OLD', '$BUILD', 0.2, 2)")
                                                            case_ "rerun: the newest run by ID has no artifact; an older re-run is fresh and good: STOPS" "$F" false 1
F=$(fixture oldmoved "runs['$OLD']=run('$OLD', '$BUILD', 0.3, run_attempt=2); atts['stage-attestation-$OLD-2']=att('$OLD', '$BUILD', 0.2, 2, p=pairs[:3])")
                                                            case_ "rerun: an OLD run re-run today reads 0136 (the database moved): STOPS" "$F" true 1
# --- the record in the build commit
F=$(fixture genuine2);                                      case_ "record: the run number (431) in place of the run ID: STOPS" "$F" true 1 "$B_RUNNO"
                                                            case_ "record: a digest that is not the attested set's: STOPS" "$F" true 1 "$B_BADDIG"
                                                            case_ "record: the old one-line form: STOPS" "$F" false 1 "$B_OLDFORM"
[ "$before" = "$(git -C "$root" status --porcelain 2>/dev/null; git -C "$root" diff 2>/dev/null | sha256sum)" ] || { echo "FAIL the real checkout changed during the test"; fail=$((fail+1)); }
echo "stage-policy: $pass ok, $fail failed"
node --test "$root/.github/tests/stage-attestation-check.test.mjs" >"$work/unit" 2>&1; u=$?; grep -E "^# (pass|fail)" "$work/unit" | tr '\n' ' '; echo
[ "$fail" = 0 ] && [ "$u" = 0 ]
