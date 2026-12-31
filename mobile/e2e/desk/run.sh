#!/usr/bin/env bash
# Club workspace journeys on the LOCAL disposable API: loads the device states at <stage> (rebuilds the local database),
# runs e2e/desk/journeys.mjs with the app's own server source, then stops the API.   bash mobile/e2e/desk/run.sh 080t
set -u
cd "$(dirname "$0")/.."/..
stage=${1:?stage}
bash e2e/device-states/load.sh "$stage" booking >/dev/null || { echo "SETUP: device states did not load"; exit 2; }
cd ..
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" node --experimental-transform-types --no-warnings \
  --import ./supabase/tests/api/register.mjs mobile/e2e/desk/journeys.mjs; rc=$?
bash supabase/tests/api/stop.sh >/dev/null 2>&1 || true
exit $rc
