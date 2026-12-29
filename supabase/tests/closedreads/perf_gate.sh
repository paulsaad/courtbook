#!/usr/bin/env bash
# What the gate (0175) costs per request: the same calls through the real PostgREST on the same filled database, without
# and with it, in alternating rounds. LOCAL ONLY; numbers are this machine's, only the DIFFERENCE is meant.
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/perf_gate.sh      (courtbook_test at 0176: run.sh)
set -u; cd "$(dirname "$0")/../../.."; export PSQL=${PSQL:-psql}; rm -f /tmp/perf_*.json
trap 'bash supabase/tests/api/stop.sh >/dev/null 2>&1; $PSQL -X -q -d postgres -c "alter role authenticator in database courtbook_api reset pgrst.db_pre_request" >/dev/null 2>&1' EXIT
for r in 1 2 3; do for g in off on; do
  API_UNDO_0175=$([ $g = off ] && echo 1) bash supabase/tests/api/start.sh >/tmp/perf_api.log 2>&1 || { cat /tmp/perf_api.log; exit 2; }
  [ $g = off ] && $PSQL -X -q -d courtbook_api -c "create index if not exists account_deletions_subject_idx on account_deletions (subject_id)" >/dev/null
  . /tmp/courtbook-api/env; for i in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
  GATE=$g ROUND=$r node supabase/tests/closedreads/perf_gate.mjs || exit 1
done; done
node supabase/tests/closedreads/perf_gate.mjs report
