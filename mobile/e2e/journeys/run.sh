#!/usr/bin/env bash
# Builds the local test database at STAGE (default 0126: Main's CONTRACT-080 rev 2), seeds the journey
# fixtures, runs the journeys, writes a machine-readable report, stops the API. LOCAL ONLY.
#   bash e2e/journeys/run.sh [stage]         (from mobile/)
set -u
cd "$(dirname "$0")/../.."
stage=${1:-${STAGE:-0126}}
PSQL=${PSQL:-"sudo -u postgres psql"}
bash e2e/db/build.sh "$stage" || exit 2
source e2e/caps.sh
for f in e2e/journeys/seed.sql e2e/journeys/seed-*.sql; do $PSQL -q -d courtbook_api -f "$f" >/dev/null || { echo "seed failed: $f"; bash ../supabase/tests/api/stop.sh; exit 2; }; done
mkdir -p e2e/journeys/out
npx jest -c e2e/journeys/jest.config.js --forceExit --json --outputFile=e2e/journeys/out/report-$stage.json "${@:2}"; rc=$?
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
python3 - "$stage" <<'PY'
import json, sys
r = json.load(open(f"e2e/journeys/out/report-{sys.argv[1]}.json"))
for f in r["testResults"]:
    for t in f["assertionResults"]:
        st = "SKIPPED" if t["status"] in ("pending", "skipped") else t["status"].upper()   # an interface this stage lacks (caps)
        print(f"{st:8}{t['fullName']}")
print(f"\nstage {sys.argv[1]}: {r['numPassedTests']} passed, {r['numFailedTests']} failed, {r['numPendingTests']} skipped (interface not on this stage)")
PY
exit $rc
