#!/usr/bin/env bash
# Stage s18 switched on and off while people use the API (Paul, 28 Dec, part 2). The real migration and undo files, the
# real PostgREST, HTTP traffic all along. LOCAL ONLY; needs courtbook_test at 0176 (run.sh).
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/activation.sh
set -u
cd "$(dirname "$0")/../../.."; export PSQL=${PSQL:-psql}
# clean start: no gate setting left by an earlier local run, in any database
for d in $($PSQL -X -At -d postgres -c "select datname from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase join pg_roles r on r.oid = s.setrole where r.rolname = 'authenticator'"); do
  $PSQL -X -q -d postgres -c "alter role authenticator in database \"$d\" reset pgrst.db_pre_request"; done
API_UNDO_0175=1 bash supabase/tests/api/start.sh >/tmp/act_api.log 2>&1 || { cat /tmp/act_api.log; exit 2; }
. /tmp/courtbook-api/env; export API_URL API_JWT_SECRET API_DB
$PSQL -X -q -d "$API_DB" -c "drop schema private cascade" >/dev/null 2>&1   # exactly 0174: the undo keeps an empty gate function
# run.sh's own t_* helpers are not in any real database, and 0176 rightly refuses functions it does not know
$PSQL -X -q -At -d "$API_DB" -c "select 'drop function ' || oid::regprocedure || ' cascade;' from pg_proc where pronamespace = 'public'::regnamespace and proname like 't\_%'" | $PSQL -X -q -d "$API_DB" -v ON_ERROR_STOP=1 >/dev/null || exit 2
trap '$PSQL -X -q -d postgres -c "alter role authenticator in database courtbook_api reset pgrst.db_pre_request" >/dev/null 2>&1; bash supabase/tests/api/stop.sh >/dev/null 2>&1; $PSQL -X -q -d postgres -c "drop database if exists courtbook_other" >/dev/null 2>&1' EXIT
$PSQL -X -q -d postgres -c "drop database if exists courtbook_other" -c "create database courtbook_other" >/dev/null 2>&1
for i in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
node supabase/tests/closedreads/activation.mjs
