#!/usr/bin/env bash
# F-R1 / R-2 / F-A1 (13 Dec) through the real API: a copy of club090 served by the local PostgREST
# (supabase/tests/api/start.sh takes courtbook_test: a copy of club090 is put there), then revocation_api.mjs.
# LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/revocation_api.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists courtbook_test" -c "create database courtbook_test template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
mkdir -p /tmp/courtbook-api
bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
trap 'bash supabase/tests/api/stop.sh >/dev/null 2>&1' EXIT
. /tmp/courtbook-api/env
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac
node supabase/tests/club090/revocation_api.mjs
