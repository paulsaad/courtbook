#!/usr/bin/env bash
# Payment journeys (§2): builds the local test database at STAGE, seeds the payment fixtures, runs them. LOCAL ONLY.
#   bash e2e/payments-db/run.sh [stage]         (from mobile/)
set -u
cd "$(dirname "$0")/../.."
stage=${1:-${STAGE:-080c3}}
PSQL=${PSQL:-"sudo -u postgres psql"}
bash e2e/db/build.sh "$stage" || exit 2
source e2e/caps.sh
for f in e2e/journeys/seed.sql e2e/payments-db/seed-pay.sql e2e/payments-db/seed-sim.sql; do $PSQL -q -d courtbook_api -f "$f" >/dev/null || { echo "seed failed: $f"; bash ../supabase/tests/api/stop.sh; exit 2; }; done
# the API's pooled connections were opened before the provider setting: close them, PostgREST reconnects with it
$PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'courtbook_api' and usename = 'authenticator'" >/dev/null
for i in $(seq 1 20); do [ "$(curl -s -o /dev/null -w '%{http_code}' 'http://127.0.0.1:54329/rest/v1/clubs?select=id&limit=1')" = 200 ] && break; sleep 0.5; done
mkdir -p e2e/journeys/out
npx jest -c e2e/payments-db/jest.config.js --forceExit --json --outputFile=e2e/journeys/out/payments-$stage.json "${@:2}"; rc=$?
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
python3 - "$stage" <<'PY'
import json, sys
r = json.load(open(f"e2e/journeys/out/payments-{sys.argv[1]}.json"))
for f in r["testResults"]:
    for t in f["assertionResults"]:
        st = "SKIPPED" if t["status"] in ("pending", "skipped") else t["status"].upper()   # an interface this stage lacks (caps)
        print(f"{st:8}{t['fullName']}")
print(f"\nstage {sys.argv[1]}: {r['numPassedTests']} passed, {r['numFailedTests']} failed, {r['numPendingTests']} skipped (interface not on this stage)")
PY
exit $rc
