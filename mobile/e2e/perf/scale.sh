#!/usr/bin/env bash
# WS13: availability correctness and cost at N clubs on the LOCAL database (synthetic stress sizes, not adoption
# forecasts). For each N: journey seeds + seed-perf.sql (N clubs) + seed-scale.sql (variety), then scale.check.tsx (not *.journey.tsx: the perf runner globs those).
#   bash e2e/perf/scale.sh <stage> 10 50 100 500 1000 2000        (from mobile/)  → e2e/journeys/out/scale-<N>.json
set -u
cd "$(dirname "$0")/../.."
stage=$1; shift
PSQL=${PSQL:-"sudo -u postgres psql"}; rc=0
for n in "$@"; do
  bash e2e/db/build.sh "$stage" >/dev/null || exit 2
  for f in e2e/journeys/seed.sql e2e/journeys/seed-games.sql e2e/journeys/seed-load.sql; do $PSQL -q -d courtbook_api -f "$f" >/dev/null || { echo "seed failed: $f"; exit 2; }; done
  $PSQL -q -d courtbook_api -v clubs="$n" -f e2e/perf/seed-perf.sql >/dev/null || { echo "seed failed: perf"; exit 2; }
  $PSQL -q -d courtbook_api -f e2e/perf/seed-scale.sql >/dev/null || { echo "seed failed: scale"; exit 2; }
  source e2e/caps.sh >/dev/null
  SCALE_N=$n npx jest -c e2e/journeys/jest.config.js --forceExit --testMatch '<rootDir>/e2e/perf/scale.check.tsx' 2>&1 | grep -E "SCALE |✓|✕|●|Expected|Received" ; [ "${PIPESTATUS[0]}" = 0 ] || rc=1
  bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
done
exit $rc
