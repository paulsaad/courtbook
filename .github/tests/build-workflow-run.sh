#!/usr/bin/env bash
# The WHOLE mobile-build.yml, run locally with fake EAS operations (shared contract docs/release/STAGE-ATTESTATION-090.md
# §3–§4; review of 15 Dec: "execute the actual integrated build workflow with fake EAS operations").
#   [KEEP_LOGS=<dir>] bash .github/tests/build-workflow-run.sh [--only <scenario>]...
# Run from a CLEAN checkout of the FROZEN commit (promoted, numbered, stage record still staging=0135), with lockfile-
# exact node_modules at the root and in mobile/ and a local PostgreSQL. Never touches GitHub, EAS, Expo, a website,
# staging or live. It leaves the checkout at the frozen commit.
#
# 1. Evidence, produced as staging would produce it after 0136–0149: a local database recording every migration of this
#    commit (the release's rows by this commit), read by THE producer (.github/scripts/stage-attest.sh) with the
#    environment staging-db.yml gives it: the red 0149 apply run 50100000001 and the stage_attest run 50100000005.
# 2. Record 4 written from that attestation with scripts/release/stage-record.py and committed (detached): the build
#    commit. post-freeze-check.sh <frozen> <build> must PASS; with one unrelated file added it must FAIL.
# 3. mobile-build.yml (app staging, platform android, checks_only false) through .github/tests/workflow-run.py: the jobs
#    database-stage → target → build in order, every if: evaluated, every run: step executed for real in this checkout
#    (stage gate, stage compatibility on a local 0149 database, type-check, unit tests, release bundling, artwork,
#    numbered stage, environment and secret-placement checks). Only what lies outside this machine is faked:
#      gh       a stub serving the scenario's runs (paged, with total_count), run details and attempt-named artifacts
#      eas      a fake CLI: an EAS environment store (env:list / pull / set / delete) and `eas build`, which is RECORDED
#               in a log and never sent anywhere; any other eas command fails the step
#      fetch()  answers for api.expo.dev (signing credentials), staging.matchslot.app (the API routes: 401 JSON) and
#               matchslot.app (legal pages); every other request goes to the real fetch
#      npm ci   verifies node_modules is exactly the lockfile (version per path) instead of reinstalling
#      sudo / systemctl   the runner's service manager mapped to `service` (local PostgreSQL)
# 4. Scenarios. Genuine evidence must REACH the fake `eas build` exactly once with the staging profile; every invalid
#    one must stop in the database-stage job, with the build job never run and no `eas build` in the log.
set -uo pipefail
root=$(git rev-parse --show-toplevel); cd "$root"
FROZEN=$(git rev-parse HEAD)
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "FAIL the checkout is not clean"; exit 2; }
grep -qx "staging=0135" .github/tests/website-stage-compat/deployed-stages.txt || { echo "FAIL HEAD is not the frozen commit (stage record is not staging=0135)"; exit 2; }
! git ls-tree --name-only HEAD supabase/drafts/ | grep -q . || { echo "FAIL HEAD is not promoted (supabase/drafts is not empty)"; exit 2; }
ONLY=(); while [ $# -gt 0 ]; do case "$1" in --only) ONLY+=("$2"); shift 2;; *) echo "unknown argument $1"; exit 2;; esac; done
work=$(mktemp -d); chmod 1777 "$work"
cleanup() { git -C "$root" checkout -q --detach "$FROZEN" 2>/dev/null; sudo -u postgres psql -X -q -d postgres -c "drop database if exists stage_wf" >/dev/null 2>&1; rm -rf "$work"; }
trap cleanup EXIT
R=.github/tests/website-stage-compat/deployed-stages.txt
APPLY=50100000001; NAMED=50100000005; LATER=50100000009; OLD=50000000001
REAL_NPM=$(command -v npm); REAL_SUDO=$(command -v sudo)

# ---- 1. evidence from THE producer ----------------------------------------------------------------------------------
git ls-tree --name-only HEAD supabase/migrations/ | sed 's#.*/##' | grep -E '^[0-9]{4}_.+\.sql$' > "$work/names"
mkdir -p "$work/p/supabase/migrations" "$work/p/.github/scripts" "$work/p/.github/workflows"
while read -r n; do : > "$work/p/supabase/migrations/$n"; done < "$work/names"
git show HEAD:.github/scripts/stage-attest.sh > "$work/p/.github/scripts/stage-attest.sh"
git show HEAD:.github/workflows/staging-db.yml > "$work/p/.github/workflows/staging-db.yml"
chmod -R a+rX "$work"
pg() { sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 "$@"; }
pg -d postgres -c "drop database if exists stage_wf" -c "create database stage_wf" >/dev/null
pg -d stage_wf -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz default now(), sha text)" >/dev/null
awk -v s="${FROZEN:0:7}" '{ printf "insert into staging_meta.applied (name, sha) values (%c%s%c, %c%s%c);\n", 39, $0, 39, 39, ($0 >= "0136" ? s : "a1b2c3d"), 39 }' "$work/names" | pg -d stage_wf >/dev/null
produce() { # produce <out> <run id> <attempt> <sha> <action>   THE producer, with staging-db.yml's environment
  sudo -u postgres env REF=pwznauyioqykdwodwpvx GITHUB_RUN_ID="$2" GITHUB_RUN_ATTEMPT="$3" GITHUB_RUN_NUMBER=431 GITHUB_SHA="$4" \
    GITHUB_WORKFLOW_REF=paulsaad/courtbook/.github/workflows/staging-db.yml@refs/heads/int/pilot-26nov-staging GITHUB_REF_NAME=int/pilot-26nov-staging \
    ACTION="$5" bash "$work/p/.github/scripts/stage-attest.sh" "postgresql:///stage_wf?host=/var/run/postgresql" "$work/tmp.json" >/dev/null 2>&1
  cp "$work/tmp.json" "$1"; }
mkdir -p "$work/att"
produce "$work/att/apply.json" $APPLY 1 "$FROZEN" apply
produce "$work/att/named.json" $NAMED 1 "$FROZEN" stage_attest
produce "$work/att/named2.json" $NAMED 2 "$FROZEN" stage_attest
sleep 2   # the reruns below read the database after the named run did (a later database clock)
produce "$work/att/old2.json" $OLD 2 "$FROZEN^" check
pg -d stage_wf -c "delete from staging_meta.applied where name >= '0137'" >/dev/null
produce "$work/att/at0136.json" $OLD 2 "$FROZEN" check
pg -d postgres -c "drop database stage_wf" -c "create database stage_wf" >/dev/null
produce "$work/att/okfalse.json" $NAMED 1 "$FROZEN" stage_attest
DIGEST=$(python3 -I -c 'import json,sys; a=json.load(open(sys.argv[1])); assert a["ok"] and a["stage"]=="0149" and a["contiguous"] and a["applied_count"]==int(sys.argv[2]); print(a["applied_sha256"])' "$work/att/named.json" "$(wc -l < "$work/names")") \
  || { echo "FAIL the producer did not attest 0149 with every migration"; exit 1; }
python3 -I -c 'import json,sys; a=json.load(open(sys.argv[1])); assert a["ok"] is False' "$work/att/okfalse.json" || { echo "FAIL the producer did not keep a failed read"; exit 1; }
echo "evidence: THE producer attests 0149, $(wc -l < "$work/names") migrations, applied_sha256 $DIGEST (run $NAMED); a failed read is kept with ok false"

# ---- 2. record 4 and the post-freeze check ------------------------------------------------------------------------
commit_record() { # commit_record <run id> <digest> [extra shell] → the build commit (detached on FROZEN)
  git checkout -q --detach "$FROZEN"
  python3 -I scripts/release/stage-record.py expected <(git show "$FROZEN:$R") supabase/migrations "$1" "$2" > "$work/rec" && cp "$work/rec" "$R"
  [ -n "${3:-}" ] && eval "$3"
  git add -A && git -c user.name=rehearsal -c user.email=rehearsal@local commit -qm "rehearsal: record 4 (run $1) [no-deploy]" && git rev-parse HEAD; }
BUILD=$(commit_record $NAMED "$DIGEST")
BUILD_APPLY=$(commit_record $APPLY "$DIGEST")
BUILD_EXTRA=$(commit_record $NAMED "$DIGEST" 'echo "unrelated" > docs/AFTER-FREEZE.md')
BUILD_BADDIG=$(commit_record $NAMED "$(printf 'ab%.0s' $(seq 32))")
BADPROD=$(git checkout -q --detach "$FROZEN"; echo "# changed" >> .github/scripts/stage-attest.sh; git -c user.name=r -c user.email=r@l commit -qam "a run on another producer [no-deploy]"; git rev-parse HEAD)
git checkout -q --detach "$FROZEN"
pass=0; fail=0
okc() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1 [got $2 want $3]"; fi; }
[ "$(git diff --name-only "$FROZEN" "$BUILD")" = "$R" ]; okc "record 4 is one commit changing only $R" $? 0
bash scripts/release/post-freeze-check.sh "$FROZEN" "$BUILD" > "$work/pf.log" 2>&1; okc "post-freeze: frozen → record 4: PASS" $? 0
bash scripts/release/post-freeze-check.sh "$FROZEN" "$BUILD_APPLY" > "$work/pf2.log" 2>&1; okc "post-freeze: frozen → record 4 naming the red apply run: PASS" $? 0
bash scripts/release/post-freeze-check.sh "$FROZEN" "$BUILD_EXTRA" > "$work/pf3.log" 2>&1; okc "post-freeze: frozen → record 4 + one unrelated file: FAIL" $? 1
grep -q "docs/AFTER-FREEZE.md" "$work/pf3.log"; okc "  … and it names the unrelated file" $? 0
bash scripts/release/post-freeze-check.sh "$FROZEN" "$BUILD_BADDIG" > "$work/pf4.log" 2>&1; okc "post-freeze: a typed but untrue digest is a well-formed record (the build gate decides): PASS" $? 0

# ---- 3. the fakes -------------------------------------------------------------------------------------------------
B=$work/bin; mkdir -p "$B"
cat > "$B/gh" <<'SH'
#!/usr/bin/env bash
if [ "$1 $2" = "api --paginate" ]; then
  [ "$3" = "repos/paulsaad/courtbook/actions/workflows/staging-db.yml/runs?per_page=100" ] || exit 1
  if [ -f "$FIX/history-fails" ]; then head -1 "$FIX/pages.json"; exit 1; fi
  cat "$FIX/pages.json"; exit 0
fi
case "$1 $2" in
  "api repos/paulsaad/courtbook/actions/runs/"*) id=${2##*/}; [ -f "$FIX/run-$id.json" ] && cat "$FIX/run-$id.json" || exit 1;;
  "run download") n=$(echo "$@" | sed -nE 's/.* -n ([^ ]+).*/\1/p'); d=${@: -1}; [ -f "$FIX/$n.json" ] || exit 1; mkdir -p "$d"; cp "$FIX/$n.json" "$d/stage-attestation.json";;
  *) echo "gh stub: unexpected: $*" >&2; exit 1;;
esac
SH
cat > "$B/eas" <<'SH'
#!/usr/bin/env bash
# fake EAS CLI: an environment store and a recorded build; nothing leaves this machine
echo "eas $*" >> "$EAS_LOG"
arg() { local k=$1; shift; while [ $# -gt 0 ]; do [ "$1" = "$k" ] && { echo "$2"; return; }; shift; done; }
case "$1" in
  --version) echo "eas-cli/16.0.0 linux-x64 node-v22 (fake)";;
  env:list) python3 -I - "$EAS_STORE" "$2" "$(arg --scope "$@")" <<'PY'
import json, sys
store, env, scope = sys.argv[1:4]
s = json.load(open(store)).get(env, {})
print(f"Environment: {env}")
for k, v in s.items():
    if v.get("scope", "project") == (scope or "project"): print(f"{k}={v['value']}")
PY
  ;;
  env:pull) python3 -I - "$EAS_STORE" "$2" "$(arg --path "$@")" <<'PY'
import json, sys
store, env, path = sys.argv[1:4]
s = json.load(open(store)).get(env, {})
with open(path, "w") as f:
    for k, v in s.items():
        f.write(f"# {k}=***** (secret)\n" if v.get("visibility") == "secret" else f"{k}={v['value']}\n")
PY
  ;;
  env:set) python3 -I - "$EAS_STORE" "$2" "$(arg --name "$@")" "$(arg --value "$@")" "$(arg --visibility "$@")" <<'PY'
import json, sys
store, env, name, value, vis = sys.argv[1:6]
s = json.load(open(store)); s.setdefault(env, {})[name] = {"value": value, "visibility": vis or "plaintext", "scope": "project"}
json.dump(s, open(store, "w"))
PY
  ;;
  env:delete) python3 -I - "$EAS_STORE" "$2" "$(arg --variable-name "$@")" <<'PY'
import json, sys
store, env, name = sys.argv[1:4]
s = json.load(open(store)); s.get(env, {}).pop(name, None); json.dump(s, open(store, "w"))
PY
  ;;
  build) echo "FAKE eas build: recorded in the log, nothing was sent to EAS"; echo "BUILD $*" >> "$EAS_LOG";;
  *) echo "fake eas: unexpected command: $*" >&2; exit 3;;
esac
SH
cat > "$B/npm" <<SH
#!/usr/bin/env bash
# npm ci: the installed tree must be exactly the lockfile (version per path). Where node_modules is installed it is
# verified, not reinstalled. Where there is none (check-bundle.sh's isolated copy of mobile/), and package-lock.json is
# byte for byte a workspace lockfile whose installed tree verifies, that tree is hard-linked in: the same files a fresh
# npm ci would write, without the disk space. Anything else fails.
verify() { python3 -I - "\$1" <<'PY2'
import json, sys, os
d = sys.argv[1]
lock = json.load(open(os.path.join(d, "package-lock.json")))["packages"]
hidden = json.load(open(os.path.join(d, "node_modules/.package-lock.json")))["packages"]
bad = [p for p, v in hidden.items() if lock.get(p, {}).get("version") != v.get("version")]
missing = [p for p, v in lock.items() if p and not v.get("optional") and not v.get("devOptional") and p not in hidden]
if bad: sys.exit(f"npm ci (verified): {len(bad)} installed packages are not the lockfile's: {bad[:5]}")
if missing: sys.exit(f"npm ci (verified): {len(missing)} lockfile packages are not installed: {missing[:5]}")
print(f"npm ci (verified, not reinstalled): {len(hidden)} installed packages = package-lock.json in {d}")
PY2
}
if [ "\${1:-}" = ci ]; then
  if [ -d node_modules ]; then verify "\$PWD"; exit \$?; fi
  for src in "$root" "$root/mobile"; do
    if cmp -s package-lock.json "\$src/package-lock.json" && verify "\$src" >/dev/null; then
      cp -al "\$src/node_modules" node_modules && verify "\$PWD" && echo "npm ci (lockfile byte-identical to \$src): its verified tree hard-linked in"; exit \$?
    fi
  done
  echo "npm ci shim: no verified tree for this lockfile; a real install is needed" >&2; exit 1
fi
exec "$REAL_NPM" "\$@"
SH
cat > "$B/sudo" <<SH
#!/usr/bin/env bash
# sudo's own options first (-u postgres …), then the command with this PATH (so systemctl below is found)
opts=(); while [ \$# -gt 0 ] && [ "\${1#-}" != "\$1" ]; do case "\$1" in -u|-g) opts+=("\$1" "\$2"); shift 2;; *) opts+=("\$1"); shift;; esac; done
exec "$REAL_SUDO" "\${opts[@]}" env "PATH=\$PATH" "\$@"
SH
cat > "$B/systemctl" <<'SH'
#!/usr/bin/env bash
[ "$1" = start ] && exec service "${2%.service}" start
echo "systemctl shim: $*" >&2; exit 1
SH
chmod +x "$B"/*
cat > "$work/net.mjs" <<'JS'
// fake outside services for the build's checks; everything else goes to the real fetch
const realFetch = globalThis.fetch;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.host === "api.expo.dev" && url.pathname === "/graphql") {
    const { variables } = JSON.parse(init?.body ?? "{}");
    return json(200, { data: { app: { byFullName: { androidAppCredentials: [{ applicationIdentifier: variables.appId,
      androidAppBuildCredentialsList: [{ name: "fake", isDefault: true, androidKeystore: { type: "JKS", keyAlias: "fake", createdAt: "2026-11-01" } }] }], iosAppCredentials: [] } } } });
  }
  if (url.host === "staging.matchslot.app" && url.pathname.startsWith("/api/")) return json(401, { error: "unauthorized" });
  if (url.host === "matchslot.app") return new Response("<html><body>legal page</body></html>", { status: 200, headers: { "content-type": "text/html" } });
  return realFetch(input, init);
};
JS

# ---- 4. scenarios -------------------------------------------------------------------------------------------------
fixture() { # fixture NAME [python edits] → fixture dir. Genuine: the red apply run and the named stage_attest run, each started
            # one minute before its own attestation's read_at (the producer's database clock)
  local f=$work/fix-$1; mkdir -p "$f"
  python3 -I - "$f" "$work/att" "$FROZEN" "${2:-}" <<'PY'
import json, sys, datetime
f, att, frozen, edit = sys.argv[1:5]
now = datetime.datetime.now(datetime.timezone.utc); iso = lambda m: (now - datetime.timedelta(minutes=m)).strftime("%Y-%m-%dT%H:%M:%SZ")
A = lambda n: json.load(open(f"{att}/{n}.json"))
def before(a, m=1):  # m minutes before an attestation's read_at
    t = datetime.datetime.strptime(a["read_at"], "%Y-%m-%dT%H:%M:%SZ") - datetime.timedelta(minutes=m)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")
def plus(t, m): return (datetime.datetime.strptime(t, "%Y-%m-%dT%H:%M:%SZ") + datetime.timedelta(minutes=m)).strftime("%Y-%m-%dT%H:%M:%SZ")
def run(i, sha, start, **kw): return {"id": int(i), "repository": {"full_name": "paulsaad/courtbook"}, "path": ".github/workflows/staging-db.yml", "event": "workflow_dispatch",
    "head_branch": "int/pilot-26nov-staging", "status": "completed", "conclusion": "success", "head_sha": sha, "run_attempt": 1, "run_started_at": start,
    "updated_at": plus(start, 2), **kw}
runs = {"50100000001": run("50100000001", frozen, before(A("apply"), 2), conclusion="failure"), "50100000005": run("50100000005", frozen, before(A("named")))}
atts = {"stage-attestation-50100000001-1": A("apply"), "stage-attestation-50100000005-1": A("named")}
detail = {}; page_size, total_extra, drop_pages = 100, 0, 0
exec(edit)
listed = sorted(runs.values(), key=lambda r: -r["id"])
pages = [listed[i:i + page_size] for i in range(0, len(listed), page_size)] or [[]]
with open(f"{f}/pages.json", "w") as fh:
    for pg in pages[:len(pages) - drop_pages]: fh.write(json.dumps({"total_count": len(listed) + total_extra, "workflow_runs": pg}) + "\n")
for i, r in runs.items(): json.dump({**r, **detail.get(i, {})}, open(f"{f}/run-{i}.json", "w"))
for n, a in atts.items(): json.dump(a, open(f"{f}/{n}.json", "w"))
PY
  echo "$f"; }
scenario() { # scenario NAME BUILD_COMMIT FIXDIR WANT(build|stop) [the reason a stop must give (extended regex)]
  if [ ${#ONLY[@]} -gt 0 ] && [[ ! " ${ONLY[*]} " =~ " $1 " ]]; then return; fi
  local log=$work/run-$1; mkdir -p "$log"
  git checkout -q --detach "$2"
  echo '{"development": {"EXPO_PUBLIC_SUPABASE_URL": {"value": "https://pwznauyioqykdwodwpvx.supabase.co", "visibility": "plaintext"}, "EXPO_PUBLIC_SUPABASE_ANON_KEY": {"value": "fake-anon", "visibility": "sensitive"}, "APP_VARIANT": {"value": "staging", "visibility": "plaintext"}}}' > "$log/eas-store.json"
  : > "$log/eas.log"
  local t0=$SECONDS
  python3 -I .github/tests/workflow-run.py .github/workflows/mobile-build.yml --interpolate-run --report "$log/report.json" \
    --input app=staging --input platform=android --input checks_only=false \
    --github sha="$2" --github ref=refs/heads/int/pilot-26nov-staging --github ref_name=int/pilot-26nov-staging --github repository=paulsaad/courtbook \
    --github token=fake-github-token --github run_id=50200000001 --github run_number=900 --github run_attempt=1 \
    --env-secret eas:EXPO_TOKEN=fake-expo-token --env-secret eas:STAGING_SUPABASE_URL=https://pwznauyioqykdwodwpvx.supabase.co --env-secret eas:STAGING_ANON_KEY=fake-anon \
    --env "PATH=$B:$PATH" --env "FIX=$3" --env "EAS_LOG=$log/eas.log" --env "EAS_STORE=$log/eas-store.json" --env "NODE_OPTIONS=--import=file://$work/net.mjs" \
    --env "REPO=paulsaad/courtbook" > "$log/out.txt" 2>&1
  local rc=$? secs=$((SECONDS - t0))
  local builds; builds=$(grep -c '^BUILD ' "$log/eas.log")
  local res; res=$(python3 -I -c 'import json,sys; r=json.load(open(sys.argv[1]))["jobs"]; print(" ".join(f"{k}={v["result"]}" for k,v in r.items()))' "$log/report.json" 2>/dev/null)
  local why; why=$(grep -m1 -E '::error::|Database stage PROVEN' "$log/out.txt" | cut -c1-160)
  if [ "$4" = build ]; then
    if [ $rc = 0 ] && [ "$builds" = 1 ] && grep -q '^BUILD build --platform android --profile staging --non-interactive --wait' "$log/eas.log"; then
      pass=$((pass+1)); echo "ok   $1: reached the fake eas build once (android, staging profile) [$res; ${secs}s]"; echo "       ↳ $why"
    else fail=$((fail+1)); echo "FAIL $1: wanted the build [rc $rc; eas build calls $builds; $res]"; grep -E '^\s+-- failure|::error::' "$log/out.txt" | head -8 | sed 's/^/     /'; fi
  else
    if [ $rc != 0 ] && [ "$builds" = 0 ] && [[ "$res" == *"database-stage=failure"* ]] && [[ "$res" == *"build=skipped"* ]] && { [ -z "${5:-}" ] || grep -qE "::error::.*($5)" "$log/out.txt"; }; then
      pass=$((pass+1)); echo "ok   $1: stopped in database-stage; build job never ran; no eas build [$res]"; echo "       ↳ $why"
    else fail=$((fail+1)); echo "FAIL $1: wanted a stop${5:+ for: $5} [rc $rc; eas build calls $builds; $res]"; grep -E '::error::' "$log/out.txt" | head -4 | sed 's/^/     /'; fi
  fi
  if [ -n "${KEEP_LOGS:-}" ]; then mkdir -p "$KEEP_LOGS"; cp "$log/out.txt" "$KEEP_LOGS/$1.log"; cp "$log/eas.log" "$KEEP_LOGS/$1.eas.log"; cp "$log/report.json" "$KEEP_LOGS/$1.report.json" 2>/dev/null; fi
  git checkout -q --detach "$FROZEN"; }
N="atts['stage-attestation-50100000005-1']"; RN="runs['50100000005']"
scenario genuine         "$BUILD"        "$(fixture genuine)" build
scenario decision8_red   "$BUILD_APPLY"  "$(fixture red "del runs['50100000005'], atts['stage-attestation-50100000005-1']")" build
scenario no_artifact     "$BUILD"        "$(fixture noart "del $N")" stop 'no stage attestation for its latest attempt \(stage-attestation-50100000005-1\)'
scenario pairs_tampered  "$BUILD"        "$(fixture tamper "$N['applied_pairs'][140][1]='0000000'")" stop 'is not the digest of its own pairs'
scenario failed_read     "$BUILD"        "$(fixture okfalse "$N=A('okfalse'); $RN['conclusion']='failure'")" stop 'is a failed read'
# the database clock cannot be moved here: this attestation's read_at (only) is set 30 h back, and its run started before
scenario stale_30h       "$BUILD"        "$(fixture stale "$N['read_at']=iso(1800); $RN['run_started_at']=iso(1801); runs['50100000001']['run_started_at']=iso(1900)")" stop 'was read 30\.[0-9] h ago'
scenario older_rerun_old_revision "$BUILD" "$(fixture oldrev "o=__import__('subprocess').run(['git','rev-parse',frozen+'^'],capture_output=True,text=True).stdout.strip(); a=A('old2'); a['sha']=o; runs['50000000001']=run('50000000001', o, before(a, 1/60), run_attempt=2); atts['stage-attestation-50000000001-2']=a")" stop 'latest run 50000000001: it ran commit [0-9a-f]+, which differs from this build'
scenario older_rerun_overlapping "$BUILD" "$(fixture overlap "o=__import__('subprocess').run(['git','rev-parse',frozen+'^'],capture_output=True,text=True).stdout.strip(); a=A('old2'); a['sha']=o; runs['50000000001']=run('50000000001', o, before(A('named'), 3), run_attempt=2, updated_at=plus(a['read_at'], 1)); atts['stage-attestation-50000000001-2']=a")" stop 'latest run 50000000001: it ran commit [0-9a-f]+, which differs from this build'
scenario older_rerun_db_moved "$BUILD"   "$(fixture oldmoved "a=A('at0136'); runs['50000000001']=run('50000000001', frozen, before(a, 1/60), run_attempt=2); atts['stage-attestation-50000000001-2']=a")" stop 'latest run 50000000001 attestation: the recorded set \(128, stage 0136\)'
scenario newest_without_evidence "$BUILD" "$(fixture newest "a=A('named2'); a['run_id']='50000000001'; runs['50100000009']=run('50100000009', frozen, before(A('named'), -0.5)); runs['50000000001']=run('50000000001', frozen, before(a), run_attempt=2); atts['stage-attestation-50000000001-2']=a")" stop 'latest run 50100000009: no stage attestation for its latest attempt'
scenario stale_attempt   "$BUILD"        "$(fixture attempt "$RN.update(run_attempt=2)")" stop 'no stage attestation for its latest attempt \(stage-attestation-50100000005-2\)'
scenario history_incomplete "$BUILD"     "$(fixture lost "page_size = 1; drop_pages = 1")" stop 'run history is incomplete'
scenario history_inconsistent "$BUILD"   "$(fixture incons "detail['50100000005'] = {'head_sha': '$BADPROD'}")" stop 'head_sha in the history .* differs from its detail'
scenario run_in_progress "$BUILD"        "$(fixture busy "runs['50100000009']=run('50100000009', frozen, iso(0), status='in_progress', conclusion=None)")" stop 'not finished: 50100000009'
scenario other_producer  "$BUILD"        "$(fixture prod "$RN['head_sha']='$BADPROD'; $N['sha']='$BADPROD'")" stop 'besides the stage record: .github/scripts/stage-attest.sh'
scenario unrelated_change "$BUILD_EXTRA" "$(fixture genuine2)" stop 'besides the stage record: docs/AFTER-FREEZE.md'
scenario untrue_digest   "$BUILD_BADDIG" "$(fixture genuine3)" stop 'is not the record.s \(abab'
echo "build-workflow-run: $pass ok, $fail failed"
[ "$fail" = 0 ]
