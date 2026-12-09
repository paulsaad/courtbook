#!/usr/bin/env bash
# Loads every device state into the LOCAL database (load.sh), then checks them through the app's own reads.
#   bash e2e/device-states/app-check.sh <stage>      (from mobile/)
set -u
cd "$(dirname "$0")/../.."
bash e2e/device-states/load.sh "${1:?stage}" >/dev/null || exit 2
source e2e/caps.sh
npx jest -c e2e/journeys/jest.config.js --forceExit --testMatch '<rootDir>/e2e/device-states/**/*.journey.tsx' 2>&1 | grep -E "✓|✕|Tests:|●|Expected|Received"; rc=${PIPESTATUS[0]}
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
exit $rc
