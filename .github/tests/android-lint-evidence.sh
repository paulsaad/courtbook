#!/usr/bin/env bash
# M3 (26 Dec): .github/scripts/android-lint-evidence.sh and its wiring, with negative controls.
#   bash .github/tests/android-lint-evidence.sh
# A scratch git repository stands in for the history; two fixture files stand in for the GitHub API (runs, jobs). Never
# touches GitHub. Part A: the evidence rule. Part B: the wiring in mobile-build.yml and mobile-android-lint.yml.
set -uo pipefail
root=$(git rev-parse --show-toplevel)
S="$root/.github/scripts/android-lint-evidence.sh"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
pass=0; fail=0
ok() { if [ "$2" = "$3" ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 (exit $3, want $2)"; sed 's/^/     /' "$work/out"; fail=$((fail+1)); fi; }

# ---- Part A ---------------------------------------------------------------------------------------------------------
r="$work/repo"; mkdir -p "$r"; cd "$r"; git init -q -b main
g() { git -c user.email=t@t -c user.name=t "$@"; }
mkdir -p mobile/locales mobile/config .github/tests/website-stage-compat src
echo '{"ios":{}}' > mobile/locales/ar.json; echo 'x' > mobile/config/firebase.js; echo s=1 > .github/tests/website-stage-compat/deployed-stages.txt
g add -A; g commit -qm base; L=$(git rev-parse HEAD)                                  # the linted commit
echo s=2 > .github/tests/website-stage-compat/deployed-stages.txt; echo a > src/page.tsx; g add -A
g commit -qam record; REC=$(git rev-parse HEAD)                                       # record + web change only
g checkout -qb loc "$REC"; echo '{"ios":{},"x":1}' > mobile/locales/ar.json; g commit -qam loc; LOC=$(git rev-parse HEAD)
g checkout -qb cfg "$REC"; echo y > mobile/config/firebase.js; g commit -qam cfg; CFG=$(git rev-parse HEAD)
g checkout -qb side "$L"; mkdir -p src; echo b > src/other.tsx; g add -A; g commit -qm side; SIDE=$(git rev-parse HEAD)   # not an ancestor of REC
g checkout -q main

P=.github/workflows/mobile-android-lint.yml
runs() { printf '['; local first=1; for spec in "$@"; do IFS=, read -r id sha concl ev <<<"$spec"
  [ $first = 1 ] || printf ','; first=0
  printf '{"id":%s,"head_sha":"%s","conclusion":"%s","path":"%s","event":"%s"}' "$id" "$sha" "$concl" "$P" "$ev"; done; printf ']'; }
jobs4='[{"name":"lintVitalRelease (staging)","conclusion":"success"},{"name":"lintVitalRelease (closedtest)","conclusion":"success"},{"name":"lintVitalRelease (pilot)","conclusion":"success"},{"name":"lintVitalRelease (live)","conclusion":"success"}]'
jobs2='[{"name":"lintVitalRelease (staging)","conclusion":"success"},{"name":"lintVitalRelease (closedtest)","conclusion":"success"}]'
jobsred='[{"name":"lintVitalRelease (staging)","conclusion":"success"},{"name":"lintVitalRelease (closedtest)","conclusion":"failure"},{"name":"lintVitalRelease (pilot)","conclusion":"success"},{"name":"lintVitalRelease (live)","conclusion":"success"}]'
mkdir -p "$work/jobs"; echo "$jobs4" > "$work/jobs/1.json"; echo "$jobs2" > "$work/jobs/2.json"; echo "$jobsred" > "$work/jobs/3.json"
echo "$jobs4" > "$work/jobs/4.json"

# check <name> <want exit> <build sha> <app> <platform> <checks_only> <runs json> [<expected text>]
check() { local name=$1 want=$2 sha=$3 app=$4 plat=$5 co=$6 rj=$7 text=${8:-}
  printf '%s' "$rj" > "$work/runs.json"
  BUILD_SHA=$sha APP=$app PLATFORM=$plat CHECKS_ONLY=$co REPO=o/r LINT_RUNS_JSON="$work/runs.json" LINT_JOBS_DIR="$work/jobs" \
    bash "$S" > "$work/out" 2>&1; local rc=$?
  if [ -n "$text" ] && ! grep -q "$text" "$work/out"; then rc="$rc (text '$text' missing)"; fi
  ok "$name" "$want" "$rc"; }

check "A1 lint on the build commit itself: PROVEN"                         0 "$L"   staging android false "$(runs 1,$L,success,push)" "PROVEN"
check "A2 lint on an ancestor; only the stage record and website changed"   0 "$REC" staging android false "$(runs 1,$L,success,push)" "PROVEN"
check "A3 control: Arabic locale file changed after the lint → stop"       1 "$LOC" staging android false "$(runs 1,$L,success,push)" "No Android release-lint evidence"
check "A4 same, checks_only: reported, goes on (builds nothing)"           0 "$LOC" staging android true  "$(runs 1,$L,success,push)" "a real build would stop"
check "A5 control: mobile/config changed after the lint → stop"            1 "$CFG" staging android false "$(runs 1,$L,success,push)"
check "A6 control: lint on a commit that is not in the build → stop"       1 "$REC" staging android false "$(runs 1,$SIDE,success,push)"
check "A7 control: a pull_request run (GitHub's merge commit) → stop"     1 "$REC" staging android false "$(runs 1,$L,success,pull_request)"
check "A8 workflow_dispatch run accepted"                                  0 "$REC" staging android false "$(runs 1,$L,success,workflow_dispatch)" "PROVEN"
check "A9 control: the run's matrix has no job for pilot → stop"           1 "$REC" pilot   android false "$(runs 2,$L,success,push)"
check "A10 the same run is evidence for staging"                           0 "$REC" staging android false "$(runs 2,$L,success,push)" "PROVEN"
check "A11 control: one matrix job failed → stop"                          1 "$REC" staging android false "$(runs 3,$L,success,push)"
check "A12 control: run not successful → stop"                             1 "$REC" staging android false "$(runs 1,$L,failure,push)"
check "A13 control: no runs at all → stop"                                 1 "$REC" staging android false "[]"
check "A14 a newer unusable run is skipped; an older valid one is used"   0 "$REC" closedtest android false "$(runs 4,$SIDE,success,push 1,$L,success,push)" "run 1 on"
check "A15 iOS: not applicable"                                            0 "$REC" staging ios     false "[]" "not applicable"
check "A16 control: unknown app → stop"                                    1 "$REC" other   android false "$(runs 1,$L,success,push)"
check "A17 control: lint run on another workflow path → stop"             1 "$REC" staging android false "$(runs 1,$L,success,push | sed 's#mobile-android-lint.yml#other.yml#')"
cd "$root"

# ---- Part B: wiring --------------------------------------------------------------------------------------------------
wiring() { python3 -I - "$1" "$2" "$S" <<'EOF'
import sys, yaml, subprocess
build, lint, script = sys.argv[1:4]
B = yaml.safe_load(open(build)); Lw = yaml.safe_load(open(lint))
on = Lw.get("on") or Lw.get(True)
want = subprocess.run(["bash", script, "--list"], capture_output=True, text=True).stdout.split()
errs = []
if on["push"]["paths"] != want: errs.append("lint push.paths differ from the script's native inputs")
if on["pull_request"]["paths"] != want: errs.append("lint pull_request.paths differ from the script's native inputs")
if "workflow_dispatch" not in on: errs.append("lint cannot be run by hand")
names = sorted(i["name"] for i in Lw["jobs"]["lint"]["strategy"]["matrix"]["include"])
if names != ["closedtest", "live", "pilot", "staging"]: errs.append(f"lint matrix {names}")
if Lw["jobs"]["lint"].get("name") != "lintVitalRelease (${{ matrix.name }})": errs.append("lint job name changed (the script matches it)")
j = B["jobs"].get("android-lint")
if not j: errs.append("no android-lint job")
else:
    run = " ".join(s.get("run", "") for s in j["steps"])
    if "android-lint-evidence.sh" not in run: errs.append("android-lint job does not run the script")
    if j.get("environment"): errs.append("android-lint job has an environment")
    if "secrets." in yaml.safe_dump(j): errs.append("android-lint job reads a secret")
    if not any((s.get("with") or {}).get("fetch-depth") == 0 for s in j["steps"]): errs.append("no full history")
    if j.get("if"): errs.append("android-lint job is conditional")
    if any("continue-on-error" in s for s in j["steps"]) or "continue-on-error" in j: errs.append("continue-on-error")
    env = next((s.get("env") or {}) for s in j["steps"] if "android-lint-evidence.sh" in s.get("run", ""))
    if env.get("BUILD_SHA") != "${{ github.sha }}": errs.append("BUILD_SHA is not the build commit")
def needs(j):
    n = B["jobs"][j].get("needs") or []; return [n] if isinstance(n, str) else n
def upstream(j, seen=()):
    out = set()
    for n in needs(j):
        if n not in seen: out |= {n} | upstream(n, seen + (j,))
    return out
if "android-lint" not in upstream("build"): errs.append("the build does not (transitively) need android-lint")
for j in {"build"} | upstream("build"):
    if B["jobs"][j].get("if"): errs.append(f"job {j} has its own if (could run past a failed need)")
print("; ".join(errs) or "wired"); sys.exit(1 if errs else 0)
EOF
}
W=.github/workflows
wiring $W/mobile-build.yml $W/mobile-android-lint.yml > "$work/out" 2>&1; ok "B1 wired: build needs the evidence; lint paths = native inputs; 4 apps" 0 $?
neg() { local name=$1 file=$2 from=$3 to=$4; cp $W/mobile-build.yml "$work/b.yml"; cp $W/mobile-android-lint.yml "$work/l.yml"
  python3 -I -c 'import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert a in s, a; open(p,"w").write(s.replace(a,b,1))' "$work/$file" "$from" "$to"
  wiring "$work/b.yml" "$work/l.yml" > "$work/out" 2>&1; ok "$name" 1 $?; }
neg "B2 control: target (so the build) no longer needs android-lint" b.yml 'needs: [database-stage, android-lint]' 'needs: database-stage'
neg "B3 control: lint path list drops mobile/config"     l.yml '"mobile/config/**", ' ''
neg "B4 control: lint matrix drops pilot"                l.yml '          - name: pilot' '          - name: pilotx'
neg "B5 control: evidence step made non-blocking"        b.yml '        run: bash .github/scripts/android-lint-evidence.sh' '        continue-on-error: true
        run: bash .github/scripts/android-lint-evidence.sh'
neg "B6 control: evidence checked for another commit"   b.yml 'BUILD_SHA: ${{ github.sha }}' 'BUILD_SHA: ${{ inputs.app }}'
echo "android-lint evidence: $pass ok, $fail failed"; [ $fail = 0 ]
