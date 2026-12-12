#!/usr/bin/env bash
# Booking-recovery qualification on a disposable post-0135 database, with the legacy booking door allowed and refused.
# LOCAL ONLY.   bash e2e/journeys/recovery-run.sh [stage]      (from mobile/; default 080t)
set -u
cd "$(dirname "$0")/../.."
stage=${1:-080t}
PSQL=${PSQL:-"sudo -u postgres psql"}
bash e2e/db/build.sh "$stage" || exit 2
for f in e2e/journeys/seed.sql e2e/journeys/seed-*.sql; do $PSQL -q -d courtbook_api -f "$f" >/dev/null || { echo "seed failed: $f"; bash ../supabase/tests/api/stop.sh; exit 2; }; done
rc=0
for door in allowed refused; do
  $PSQL -q -d courtbook_api -c "update app_settings set value = '$door' where key = 'legacy_booking'" >/dev/null || exit 2
  echo "== legacy booking door: $(sudo -u postgres psql -At -d courtbook_api -c "select value from app_settings where key = 'legacy_booking'")"
  LEGACY_DOOR=$door npx jest -c e2e/journeys/jest.config.js --forceExit e2e/journeys/recovery-damaged.journey.tsx 2>&1 | grep -E "✓|✕|Tests:" ; [ "${PIPESTATUS[0]}" = 0 ] || rc=1
done
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
exit $rc
