#!/usr/bin/env bash
# A player joining a game WHILE the club cancels the game's court booking (cancel_booking → sync_match_with_booking),
# under real concurrency, on a scratch copy of the local test database, dropped after. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/races/game_court_cancel_race.sh
# CONTROL=1 removes join_match's row lock on the game (FOR UPDATE) in the copy, to show the suite sees the race: a join
# that overlaps the cancellation must then end up accepted in a game without a court and never told (I3 fails).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_gamerace
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
if [ -n "${CONTROL:-}" ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 <<'SQL' || exit 2
do $$ declare d text := pg_get_functiondef('join_match(uuid)'::regprocedure); begin
  if position('where id = p_match for update;' in d) = 0 then raise exception 'control: lock line not found'; end if;
  execute replace(d, 'where id = p_match for update;', 'where id = p_match;');
end $$;
SQL
  echo "CONTROL: join_match without its row lock on the game"
fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/races/game_court_cancel_race.mjs
