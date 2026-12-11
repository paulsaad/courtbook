#!/usr/bin/env bash
# 0102 under load at a chosen volume (LOCAL ONLY, scratch database). Measures how long 0102 takes and how long player
# reads and writes of notifications and chat wait while it holds its locks; any failed operation fails the run.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> NODE_PATH=<dir with pg> \
#     bash supabase/tests/chat_privacy/volume.sh <chat notices> <other notices> [players]
# The notices are synthetic, in 0074's format ("<name>: <text>") for chat, spread over the last 90 days, 70% read.
set -u
cd "$(dirname "$0")/../../.."
CHAT=${1:?chat notices}; OTHER=${2:?other notices}; PLAYERS=${3:-2000}
T=courtbook_h4volume
export PGDATABASE=$T MIG=supabase/migrations/0102_chat_notices_without_text.sql
export PGOPTIONS='-c client_min_messages=warning'
trap 'psql -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
psql -q -d postgres -c "drop database if exists $T" -c "create database $T" >/dev/null || exit 2
psql -q -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
for f in $(ls supabase/migrations/*.sql | sort | awk -F/ '$NF < "0102"'); do   # 0001..0101 then 0102 (8 Dec: not on top of later migrations)
  psql -q -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "cannot build: $f"; exit 2; }
done
psql -q -f supabase/seed.sql >/dev/null 2>&1
(cd supabase/tests/chat_privacy && psql -X -q -At -v ON_ERROR_STOP=1 -f fixtures.sql >/dev/null 2>&1) || { echo "fixtures failed"; exit 2; }
psql -X -q -v ON_ERROR_STOP=1 >/dev/null <<SQL || { echo "volume failed"; exit 2; }
insert into auth.users (id, email) select ('f7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'v' || n || '@example.test'
  from generate_series(1, $PLAYERS) n;
update profiles set name = 'Player ' || right(id::text, 5) where id::text like 'f7000000-%';
create temp table g as select array_agg(id) a from matches where note like 'zz-chatpriv-%';
create temp table p as select array_agg(id) a from profiles where id::text like 'f7000000-%' or id::text like 'f6000000-%';
insert into notifications (profile_id, kind, match_id, actor_id, body, created_at, read_at)
select p.a[1 + (n % array_length(p.a, 1))], 'match_message', g.a[1 + (n % array_length(g.a, 1))], p.a[1 + ((n * 7 + 3) % array_length(p.a, 1))],
       'Player ' || n || ': ' || left(md5(n::text) || md5((n + 1)::text), 40 + n % 40),
       now() - (n % 7776000) * interval '1 second', case when n % 10 < 7 then now() else null end
  from generate_series(1, $CHAT) n, p, g;
insert into notifications (profile_id, kind, match_id, actor_id, body, created_at, read_at)
select p.a[1 + (n % array_length(p.a, 1))], 'player_joined', g.a[1 + (n % array_length(g.a, 1))], null, 'Someone joined your match',
       now() - (n % 7776000) * interval '1 second', case when n % 10 < 7 then now() else null end
  from generate_series(1, $OTHER) n, p, g;
analyze notifications;
SQL
echo "preflight F9 (volume bound): $(psql -X -At -F'|' -f supabase/live/chat_0102_preflight.sql | grep '^F9' | awk -F'|' '{print $NF" ("$2" notifications)"}')"
PG_MODULE=${PG_MODULE:-${NODE_PATH:-/tmp/pgdeps/node_modules}} node supabase/tests/chat_privacy/volume.mjs
rc=$?
post=$(psql -X -At -F'|' -f supabase/live/chat_0102_postcheck.sql 2>&1)
left=$(psql -X -At -c "select count(*) from notifications where kind = 'match_message' and not text_free")
echo "postcheck: $(echo "$post" | grep -c '|OK$')/$(echo "$post" | grep -c '|') OK; chat notices without the mark: $left"
[ $rc = 0 ] && [ "$left" = 0 ] && ! echo "$post" | grep -qv '|OK$'
