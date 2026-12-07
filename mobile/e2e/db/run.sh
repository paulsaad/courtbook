#!/usr/bin/env bash
# Runs the harness against the local API that build.sh started (same stage), then stops the API.
#   bash mobile/e2e/db/run.sh <stage>      (from the repository root)
set -u
cd "$(dirname "$0")/../../.."
stage=${1:?stage}
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" node --experimental-transform-types --no-warnings \
  --import ./supabase/tests/api/register.mjs mobile/e2e/db/harness.mjs "$stage"; rc=$?
bash supabase/tests/api/stop.sh >/dev/null 2>&1 || true
mkdir -p mobile/e2e/db/out && cp /tmp/native-db/"$stage".json mobile/e2e/db/out/ 2>/dev/null || true
exit $rc
