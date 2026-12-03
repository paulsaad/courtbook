#!/usr/bin/env bash
# Photo pre-approval (0111): the rules, then the races, on a scratch copy of the local test database (run.sh builds it).
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/races/photo_preapproval.sh
# CONTROL=noversion  approve_player_photo publishes whatever is pending, ignoring the reviewed version: C1 must fail.
# CONTROL=removeorder remove_player_photo deletes the approved photo before the pending one (the defect found 3 Dec):
#                     C2 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_preapproval
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
if [ "${CONTROL:-}" = noversion ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 <<'SQL' || exit 2
do $$ declare d text := pg_get_functiondef('approve_player_photo(uuid,int)'::regprocedure); begin
  if position('if not found or p.version <> p_version then' in d) = 0 then raise exception 'control: line not found'; end if;
  d := replace(d, 'if not found or p.version <> p_version then', 'if not found then');
  d := replace(d, 'delete from player_photo_pending where profile_id = p_profile and version = p_version;', 'delete from player_photo_pending where profile_id = p_profile;');
  execute d;
end $$;
SQL
  echo "CONTROL: approve_player_photo without the version check"
elif [ "${CONTROL:-}" = removeorder ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "create or replace function remove_player_photo() returns boolean language plpgsql security definer set search_path = public as \$\$
    begin delete from player_photos where profile_id = auth.uid(); delete from player_photo_pending where profile_id = auth.uid(); return true; end \$\$;" >/dev/null || exit 2
  echo "CONTROL: removal deletes the approved photo first"
elif [ -n "${CONTROL:-}" ]; then echo "unknown CONTROL=$CONTROL"; exit 2; fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/races/photo_preapproval.mjs
