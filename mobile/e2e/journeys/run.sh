#!/usr/bin/env bash
# Builds the local test database at STAGE (default 0126fix until Main's owner columns land), seeds the journey
# fixtures, runs the journeys, writes a machine-readable report, stops the API. LOCAL ONLY.
#   bash e2e/journeys/run.sh [stage]         (from mobile/)
set -u
cd "$(dirname "$0")/../.."
stage=${1:-${STAGE:-0126fix}}
PSQL=${PSQL:-"sudo -u postgres psql"}
bash e2e/db/build.sh "$stage" || exit 2
$PSQL -q -d courtbook_api -f e2e/journeys/seed.sql >/dev/null || { echo "seed failed"; bash ../supabase/tests/api/stop.sh; exit 2; }
mkdir -p e2e/journeys/out
npx jest -c e2e/journeys/jest.config.js --forceExit --json --outputFile=e2e/journeys/out/report-$stage.json "${@:2}"; rc=$?
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
python3 - "$stage" <<'PY'
import json, sys
r = json.load(open(f"e2e/journeys/out/report-{sys.argv[1]}.json"))
for f in r["testResults"]:
    for t in f["assertionResults"]: print(f"{t['status'].upper():8}{t['fullName']}")
print(f"\nstage {sys.argv[1]}: {r['numPassedTests']} passed, {r['numFailedTests']} failed")
PY
exit $rc
