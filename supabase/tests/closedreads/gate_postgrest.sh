#!/usr/bin/env bash
# Draft 128's gate through the real PostgREST (supabase/tests/api/start.sh). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh                       # courtbook_test, once
#   PSQL="sudo -u postgres psql" [CONTROL=nodraft] bash supabase/tests/closedreads/gate_postgrest.sh
set -u
cd "$(dirname "$0")/../../.."
export PSQL=${PSQL:-psql}
bash supabase/tests/api/start.sh >/tmp/gate_api.log 2>&1 || { cat /tmp/gate_api.log; exit 2; }
trap '$PSQL -X -q -d postgres -c "alter role authenticator in database courtbook_api reset pgrst.db_pre_request" >/dev/null 2>&1; bash supabase/tests/api/stop.sh >/dev/null 2>&1' EXIT
. /tmp/courtbook-api/env
export API_URL API_JWT_SECRET API_DB
if [ "${CONTROL:-}" = nodraft ]; then   # courtbook_test holds 0175 already: its own undo gives the stage before it
  $PSQL -X -q -d "$API_DB" -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0175_down.sql >/dev/null 2>&1 || { echo "undo did not apply"; exit 2; }
  $PSQL -X -q -d "$API_DB" -c "notify pgrst, 'reload config'" -c "notify pgrst, 'reload schema'" >/dev/null
else
  # authenticator exists only now (start.sh creates it), so the draft's registration of the gate applies here
  $PSQL -X -q -d "$API_DB" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0175_closed_account_reads.sql >/dev/null || { echo "draft did not apply"; exit 2; }
  $PSQL -X -q -d "$API_DB" -c "notify pgrst, 'reload config'" -c "notify pgrst, 'reload schema'" >/dev/null
fi
for i in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
sleep 2   # the config reload is asynchronous
node supabase/tests/closedreads/gate_postgrest.mjs
