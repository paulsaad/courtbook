#!/usr/bin/env bash
# A local copy of Supabase's database API for acceptance tests: PostgREST (the same server Supabase runs) on a scratch
# copy of the local replica, behind a tiny proxy at http://127.0.0.1:54329 that serves it at /rest/v1 like Supabase.
# The website's and the app's own supabase-js calls (queries, embeds, RPCs, RLS) then run unchanged against it.
# LOCAL ONLY. No Auth server: tests sign their own JWTs with the scratch secret (same claims as Supabase Auth).
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh            # build courtbook_test
#   PSQL="sudo -u postgres psql" bash supabase/tests/api/start.sh       # → API up; prints the env to use
#   ...tests...
#   bash supabase/tests/api/stop.sh
set -eu
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_api
BIN=${PGRST_BIN:-/tmp/pgrst/postgrest}
if [ ! -x "$BIN" ]; then
  mkdir -p "$(dirname "$BIN")"
  curl -sSL -o /tmp/pgrst/pgrst.tar.xz https://github.com/PostgREST/postgrest/releases/download/v12.2.3/postgrest-v12.2.3-linux-static-x64.tar.xz
  tar xJf /tmp/pgrst/pgrst.tar.xz -C "$(dirname "$BIN")"
fi
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
bash supabase/tests/api/stop.sh >/dev/null 2>&1 || true
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null
SECRET=local-acceptance-secret-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
PASS=api-$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')
$PSQL -q -d $DB -v ON_ERROR_STOP=1 <<SQL >/dev/null
-- Supabase's own definitions (the replica's shim reads only the older claim setting)
create or replace function auth.uid() returns uuid language sql stable as \$\$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$\$;
do \$\$ begin create role authenticator login noinherit; exception when duplicate_object then null; end \$\$;
alter role authenticator with login noinherit password '$PASS';
grant anon, authenticated, service_role to authenticator;
-- 0124's push_sender: on Supabase authenticator exists before any migration, so 0124 grants it there; on a fresh runner
-- authenticator is only created here, after run.sh applied 0124, so the same grant is made here
do \$\$ begin if exists (select 1 from pg_roles where rolname = 'push_sender') then execute 'grant push_sender to authenticator'; end if; end \$\$;
SQL
# 0175 (closed accounts): its gate is registered per database, which a template copy does not carry. Registered here as the
# migration does it on Supabase, so every API suite runs with the gate live once the stage has it.
# API_UNDO_0175=1: the same database with 0175 undone, to compare a journey with and without the gate.
# Later stages are undone first, newest first (29 Dec: 0177 adds a client function that 0176, applied again, rightly refuses).
if [ "${API_UNDO_0175:-}" = 1 ] && [ "$($PSQL -At -d $DB -c "select to_regprocedure('admin_sport_usage()') is not null")" = t ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0177_down.sql >/dev/null 2>&1 || { echo "0177 undo failed"; exit 2; }
fi
[ "${API_UNDO_0175:-}" = 1 ] && { $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0175_down.sql >/dev/null 2>&1 || { echo "0175 undo failed"; exit 2; }; }
if [ "${API_UNDO_0175:-}" != 1 ] && [ "$($PSQL -At -d $DB -c "select to_regprocedure('private.request_gate()') is not null")" = t ]; then
  $PSQL -q -d $DB -c "alter role authenticator in database $DB set pgrst.db_pre_request = 'private.request_gate'" >/dev/null; echo "API_GATE=on"
fi
mkdir -p /tmp/courtbook-api
cat > /tmp/courtbook-api/pgrst.conf <<CONF
db-uri = "postgres://authenticator:$PASS@127.0.0.1:5432/$DB"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = 3011
db-pool = 20
CONF
nohup "$BIN" /tmp/courtbook-api/pgrst.conf > /tmp/courtbook-api/pgrst.log 2>&1 &
echo $! > /tmp/courtbook-api/pgrst.pid
API_JWT_SECRET=$SECRET nohup node supabase/tests/api/proxy.mjs > /tmp/courtbook-api/proxy.log 2>&1 &
echo $! > /tmp/courtbook-api/proxy.pid
for i in $(seq 1 40); do curl -s -o /dev/null http://127.0.0.1:54329/rest/v1/ && break; sleep 0.5; done
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:54329/rest/v1/clubs?select=id\&limit=1)
echo "API_URL=http://127.0.0.1:54329"
echo "API_JWT_SECRET=$SECRET"
echo "API_DB=$DB"
echo "API_CHECK=$code"
printf '%s\n' "API_URL=http://127.0.0.1:54329" "API_JWT_SECRET=$SECRET" "API_DB=$DB" > /tmp/courtbook-api/env
