#!/usr/bin/env bash
# Performance campaign on the LOCAL test database: journey seeds + seed-perf.sql at N clubs, then the perf journeys.
#   bash e2e/perf/run.sh [clubs=100] [label=run] [stage=0126]        (from mobile/)
#   PERF_SET="0 1 2 nav" bash e2e/perf/run.sh 500 avail 080c3          (a subset: Home, Courts, club page, navigation)   → e2e/journeys/out/perf-<label>.json
set -u
cd "$(dirname "$0")/../.."
clubs=${1:-100}; label=${2:-run}; stage=${3:-0126}
PSQL=${PSQL:-"sudo -u postgres psql"}
bash e2e/db/build.sh "$stage" || exit 2
for f in e2e/journeys/seed.sql e2e/journeys/seed-games.sql e2e/journeys/seed-load.sql; do $PSQL -q -d courtbook_api -f "$f" >/dev/null || { echo "seed failed: $f"; exit 2; }; done
$PSQL -q -d courtbook_api -v clubs="$clubs" -f e2e/perf/seed-perf.sql >/dev/null || { echo "seed failed: perf"; exit 2; }
# WS12 (overnight 7→8 Dec): PERF_DELAY_MS adds that latency to EVERY request through the local fault proxy (a slow
# network), so request counts, duplicates and time to usable can be compared with a run without it.
if [ -n "${PERF_DELAY_MS:-}" ]; then
  api=$(grep -E '^API_URL=' /tmp/courtbook-api/env 2>/dev/null | cut -d= -f2-); api=${api:-http://127.0.0.1:54329}
  curl -s -X POST "$api/__fault" -d "{\"match\":\"/\",\"mode\":\"delay\",\"ms\":$PERF_DELAY_MS,\"count\":100000000}" >/dev/null && echo "latency: +${PERF_DELAY_MS} ms on every request"
fi
rm -f "e2e/journeys/out/perf-$label-$clubs.json"; rc=0
n=$(grep -c '^  \["' e2e/perf/perf.journey.tsx)
# PERF_SET="1 2 nav": only those (screen indexes, nav, switch); default every screen, nav and switch
for i in ${PERF_SET:-$(seq 0 $((n - 1))) nav switch}; do
  PERF_ONLY=$i PERF_LABEL="$label-$clubs" npx jest -c e2e/journeys/jest.config.js --forceExit --testMatch '<rootDir>/e2e/perf/**/*.journey.tsx' "${@:4}" 2>&1 \
    | grep -E "^\s+PERF [^r]|✓|✕|●|loading:|Expected|Received" ; [ "${PIPESTATUS[0]}" = 0 ] || rc=1
done
python3 -c "import json,sys; r=json.load(open(sys.argv[1])); [print(f'{k:28} req {v.get(\"requests\",v.get(\"requestsPerSwitch\"))!s:>6}  kB {v.get(\"kb\",\"-\")!s:>6}  dup {len(v.get(\"duplicates\",[]))}  usable {v.get(\"settleMs\",\"-\")!s:>5} ms  idle {v.get(\"idleMs\",\"-\")!s:>6} ms  els {v.get(\"elements\",\"-\")!s:>5}  cache {v.get(\"cacheEntries\")} / {v.get(\"cacheBytes\",\"-\")} B  intervals {v.get(\"intervalsRunning\",\"-\")}') for k,v in r.items()]" "e2e/journeys/out/perf-$label-$clubs.json"
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
exit $rc
