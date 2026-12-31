#!/usr/bin/env bash
# Candidate-7 integration run, LOCAL ONLY (the disposable local database; nothing remote, no build, no publication).
#   bash e2e/release/integrate-080.sh <stage> [manifest.json]        (from mobile/)
# <stage>: the pins.json stage pinned to Main's FINAL backend commit (every migration from its exact commit, no local
# proposal). Runs every suite against it, derives the negative-control stages from it, and prints one table.
# A suite that needs an interface the stage lacks is SKIPPED (caps), and any skip of a required capability is BLOCKED:
# the run does not pass. Exit 0 only if everything required passed and every negative control was caught.
set -u
cd "$(dirname "$0")/../.."
stage=${1:?stage pinned to the final backend}; manifest=${2:-}
REQUIRED_CAPS=${REQUIRED_CAPS:-"0130,0132,summary,summary_after,order"}   # 0132: an authoritative payment state (Main)
log=e2e/journeys/out/integrate-$stage; mkdir -p "$log"
rows=(); bad=0
row() { rows+=("$(printf '%-34s %-8s %s' "$1" "$2" "$3")"); [ "$2" = PASS ] || [ "$2" = CAUGHT ] || bad=1; }
# the suites' own SKIPPED lines, with their reason (the journey's name says what it needs), into the summary
# WS17 (overnight 7→8 Dec): every skip is classified. NOT-APPLICABLE: the test proves how the app behaves on a server
# WITHOUT an interface ("a server without …"); on a stage that has it, it cannot run and is expected not to, and it does
# not block. Every other skip is a missing prerequisite: BLOCKED (a mandatory test that did not run).
NA='server (without|WITHOUT)'
skips() { grep '^SKIPPED' "$1" | cut -c9- | while IFS= read -r t; do
  if echo "$t" | grep -qE "$NA"; then echo "    skipped (not applicable, expected, not blocking): ${t:0:110}"
  else echo "    skipped (BLOCKED: prerequisite missing on this stage, blocks candidate 7): ${t:0:110}"; fi; done; }
blocking_skips() { grep '^SKIPPED' "$1" | grep -cvE "$NA"; }
count() { grep -E "^stage .*: [0-9]+ passed" "$1" | tail -1 | sed -E 's/^stage [^:]*: //'; }

python3 - "$stage" <<'PY' || { echo "no such stage"; exit 2; }
import json, sys
p = json.load(open("e2e/db/pins.json"))["stages"]; s = sys.argv[1]
if s not in p: sys.exit(1)
local = [x["file"] for x in p[s] if x.get("local")]
if local: print("WARNING: stage", s, "has local (non-Main) files:", ", ".join(local))
PY

# 0. the stage offers every interface this candidate needs
bash e2e/db/build.sh "$stage" >"$log/build.log" 2>&1 || { row build FAIL "see $log/build.log"; }
source e2e/caps.sh >/dev/null; missing=$(python3 -c "import sys; have=set(sys.argv[1].split(',')); print(','.join(c for c in sys.argv[2].split(',') if c not in have))" "${CAPS:-}" "$REQUIRED_CAPS")
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
[ -z "$missing" ] && row "backend interfaces" PASS "$CAPS" || row "backend interfaces" BLOCKED "missing: $missing"

# 1. types and unit tests
(npx tsc --noEmit -p . && npx tsc -p e2e/payments-db --noEmit) >"$log/tsc.log" 2>&1 && row typecheck PASS "app + payments harness" || row typecheck FAIL "$log/tsc.log"
npx jest --forceExit --silent >"$log/jest.log" 2>&1; rc=$?
row "unit (jest)" $([ $rc = 0 ] && echo PASS || echo FAIL) "$(grep -E '^Tests:' "$log/jest.log" | tail -1)"

# 2. every app journey, booking and price acceptance included; availability (AV-1..AV-6); photo lifecycle; a11y
bash e2e/journeys/run.sh "$stage" >"$log/journeys.log" 2>&1; rc=$?
sk=$(blocking_skips "$log/journeys.log"); row "app journeys" $([ $rc = 0 ] && { [ "$sk" -eq 0 ] && echo PASS || echo BLOCKED; } || echo FAIL) "$(count "$log/journeys.log")"
# 3. the integrated payment suite (website engine + fake gateway): payments, commercial, recovery concurrency (WS2),
#    booking-safety stress (WS4) and the pilot simulation, all at seed 7
STRESS_SEED=7 bash e2e/payments-db/run.sh "$stage" >"$log/payments.log" 2>&1; rc=$?
sk=$(blocking_skips "$log/payments.log"); row "payments+commercial+recovery+stress" $([ $rc = 0 ] && { [ "$sk" -eq 0 ] && echo PASS || echo BLOCKED; } || echo FAIL) "$(count "$log/payments.log"); $(grep -o 'STRESS seed=.*' "$log/payments.log" | head -1 | cut -c1-90)"
# 4. pilot simulations and booking-safety stress, the other agreed seeds (seed 7 ran in step 3)
for cfg in "42 5" "1001 6"; do set -- $cfg
  SIM_SEED=$1 SIM_DAYS=$2 bash e2e/payments-db/run.sh "$stage" --testPathPatterns pilot-sim >"$log/sim-$1.log" 2>&1; rc=$?
  row "simulation seed $1 ($2 days)" $([ $rc = 0 ] && echo PASS || echo FAIL) "$(count "$log/sim-$1.log")"
  STRESS_SEED=$1 bash e2e/payments-db/run.sh "$stage" --testPathPatterns stress >"$log/stress-$1.log" 2>&1; rc=$?
  row "stress seed $1" $([ $rc = 0 ] && echo PASS || echo FAIL) "$(grep -o 'STRESS seed=.*' "$log/stress-$1.log" | head -1 | cut -c1-100)"
done
# 5. device starting states (local)
bash e2e/device-states/selftest.sh "$stage" >"$log/states.log" 2>&1 && row "device states selftest" PASS "$(grep -c '^PASS' "$log/states.log") checks" || row "device states selftest" FAIL "$log/states.log"
bash e2e/device-states/app-check.sh "$stage" >"$log/states-app.log" 2>&1 && row "device states app-check" PASS "$(grep -E 'Tests:' "$log/states-app.log")" || row "device states app-check" FAIL "$log/states-app.log"
# 5b. native ↔ database harness: the app's own parsers and reserve() against the API; push token claims (WS6)
(bash e2e/db/build.sh "$stage" >/dev/null 2>&1 && cd .. && bash mobile/e2e/db/run.sh "$stage") >"$log/harness.log" 2>&1 \
  && row "native-db harness" PASS "$(grep -E '^stage ' "$log/harness.log" | tail -1 | cut -d' ' -f3-)" || row "native-db harness" FAIL "$log/harness.log"
# 6. availability measurement at 500 clubs
PERF_SET=1 bash e2e/perf/run.sh 500 integrate "$stage" >"$log/perf.log" 2>&1 && row "availability perf (500 clubs)" PASS "$(grep '^courts' "$log/perf.log" | tr -s ' ' | cut -c1-80)" || row "availability perf (500 clubs)" FAIL "$log/perf.log"

# 7. negative controls: the same stage with one protection deliberately broken; the suites must FAIL there
cp e2e/db/pins.json "$log/pins.before.json"
python3 - "$stage" <<'PY'
import json, sys
p = "e2e/db/pins.json"; d = json.load(open(p)); s = sys.argv[1]
for name, f in [("price", "price-check-broken"), ("payment-state", "payment-state-broken"), ("same-payment", "same-payment-broken"), ("ownership", "ownership-broken"), ("overlap", "overlap-broken")]:
    d["stages"][f"control-{name}-{s}"] = d["stages"][s] + [{"file": f"mobile/e2e/db/controls/{f}.control.sql", "local": True, "pr": "negative control"}]
open(p, "w").write(json.dumps(d, indent=2) + "\n")
PY
ctl() { # name, runner, args..., expected failing pattern
  local name=$1 pat=$2; shift 2
  "$@" >"$log/control-$name.log" 2>&1
  local n; n=$(grep -cE "^FAILED +($pat)" "$log/control-$name.log")
  [ "$n" -gt 0 ] && row "control: $name" CAUGHT "$n expected failures" || row "control: $name" FAIL "not caught ($log/control-$name.log)"
}
ctl price "PA-|P-1[789]" bash -c "bash e2e/journeys/run.sh control-price-$stage e2e/journeys/price-acceptance.journey.tsx; bash e2e/payments-db/run.sh control-price-$stage --testPathPatterns payments.journey"
if [[ ",$CAPS," == *",0132,"* ]]; then
  ctl payment-state "P-2[0-3]" bash e2e/payments-db/run.sh "control-payment-state-$stage" --testPathPatterns payments.journey
  ctl same-payment "P-23|P0A-" bash e2e/payments-db/run.sh "control-same-payment-$stage" --testPathPatterns payments.journey
else row "control: payment-state" SKIPPED "no payment-state function on this stage (nothing to break)"
     row "control: same-payment" SKIPPED "no payment-state function on this stage (nothing to break)"; fi
ctl ownership "S-" bash e2e/journeys/run.sh "control-ownership-$stage" e2e/journeys/security.journey.tsx
# WS4: the stress suite's own audit must catch a removed double-booking guard and a removed accepted-price check
ctl overlap "ST-" bash -c "STRESS_SEED=7 bash e2e/payments-db/run.sh control-overlap-$stage --testPathPatterns stress"
ctl stress-price "ST-" bash -c "STRESS_SEED=7 bash e2e/payments-db/run.sh control-price-$stage --testPathPatterns stress"
cp "$log/pins.before.json" e2e/db/pins.json   # its own copy back (in an overlay, git checkout would restore the backend's version)

# 8. the native release manifest: the working tree is the reviewed candidate, for its profile and backend
if [ -n "$manifest" ]; then
  backend=$(python3 e2e/release/stage_sha.py "$stage" 0130)
  if node scripts/release-manifest.mjs verify "$manifest" --profile staging --backend-contract "$backend" >"$log/manifest.log" 2>&1; then
    row "release manifest" PASS "$manifest"
  else row "release manifest" FAIL "$log/manifest.log"; fi
else row "release manifest" BLOCKED "no manifest given (generated when candidate 7 is cut)"; fi

for f in journeys payments; do [ -f "$log/$f.log" ] && rows+=("$(skips "$log/$f.log")"); done
echo; echo "integration of stage $stage ($(date -u +%FT%TZ)), logs: $log"; printf '%s\n' "${rows[@]}" | tee "$log/summary.txt"
exit $bad
