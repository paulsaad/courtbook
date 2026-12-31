#!/usr/bin/env bash
# Profile photos under real concurrency, on a scratch copy of the local test database (run.sh builds it). LOCAL ONLY / CI.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/races/photo_races.sh
# CONTROL=closing  set_player_photo forgets that a closing account cannot upload: K2 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_photorace
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
# 0117 retired pre-approval; this suite keeps its evidence for the state deployed until 0117 lands (see pre0117.sh)
bash supabase/tests/photo/pre0117.sh $DB || exit 2
if [ "${CONTROL:-}" = closing ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 <<'SQL' || exit 2
do $$ declare d text := pg_get_functiondef('set_player_photo(uuid,bytea,integer,integer)'::regprocedure); begin
  if position('if deletion_requested(p_actor) then raise exception ''account_closed''; end if;' in d) = 0 then raise exception 'control: line not found'; end if;
  execute replace(d, 'if deletion_requested(p_actor) then raise exception ''account_closed''; end if;', '');
end $$;
SQL
  echo "CONTROL: set_player_photo without the closing-account check"
elif [ -n "${CONTROL:-}" ]; then echo "unknown CONTROL=$CONTROL"; exit 2; fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/races/photo_races.mjs
