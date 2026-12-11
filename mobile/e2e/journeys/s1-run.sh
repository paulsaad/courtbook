#!/usr/bin/env bash
# WS3 (11 Dec): S1 native qualification with candidate 9's own code, legacy booking door ALLOWED then REFUSED, on a
# disposable post-0135 database (080t). LOCAL ONLY. Changes nothing outside the local database.
#   bash e2e/journeys/s1-run.sh [stage]      (from mobile/; default 080t)
set -u
cd "$(dirname "$0")/../.."
stage=${1:-080t}
PSQL=${PSQL:-"sudo -u postgres psql"}
JOURNEYS="e2e/journeys/s1-legacy.journey.tsx e2e/journeys/booking-lifecycle.journey.tsx e2e/journeys/bookings.journey.tsx e2e/journeys/availability.journey.tsx e2e/journeys/price-acceptance.journey.tsx e2e/journeys/booking-edges.journey.tsx e2e/journeys/matchmaking-post.journey.tsx e2e/journeys/recovery-damaged.journey.tsx e2e/journeys/security.journey.tsx"
rc=0
for door in allowed refused; do
  # a fresh database for each door: the journeys book fixed slots, so a second pass on the same rows would test leftovers
  bash e2e/db/build.sh "$stage" >/dev/null || exit 2
  for f in e2e/journeys/seed.sql e2e/journeys/seed-*.sql; do $PSQL -q -d courtbook_api -f "$f" >/dev/null || { echo "seed failed: $f"; bash ../supabase/tests/api/stop.sh; exit 2; }; done
  $PSQL -q -d courtbook_api -c "update app_settings set value = '$door' where key = 'legacy_booking'" >/dev/null || exit 2
  echo "== legacy booking door: $($PSQL -At -d courtbook_api -c "select value from app_settings where key = 'legacy_booking'")"
  LEGACY_DOOR=$door npx jest -c e2e/journeys/jest.config.js --forceExit $JOURNEYS 2>&1 | grep -E "^(PASS|FAIL) |Tests:|✕" ; [ "${PIPESTATUS[0]}" = 0 ] || rc=1
done
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
exit $rc
