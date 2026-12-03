#!/usr/bin/env bash
# A player joining a game WHILE the club cancels the game's court booking (cancel_booking → sync_match_with_booking),
# under real concurrency, on a scratch copy of the local test database, dropped after. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/races/game_court_cancel_race.sh
# CONTROL=join (or 1) removes join_match's row lock on the game (FOR UPDATE): a join that overlaps the cancellation then
#   ends up accepted in a game without a court and never told (J3 fails).
# CONTROL=resolve removes resolve_court's row lock on the replacement booking: a link that overlaps the club's
#   cancellation of that booking then leaves the game linked to a cancelled booking (L1 fails).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_gamerace
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
case "${CONTROL:-}" in
  "") ;;
  1|join) FN='join_match(uuid)'; FROM='where id = p_match for update;'; TO='where id = p_match;' ;;
  resolve) FN='resolve_court(uuid,uuid)'; FROM='and player_id = m.organizer_id for update;'; TO='and player_id = m.organizer_id;' ;;
  *) echo "unknown CONTROL=$CONTROL"; exit 2 ;;
esac
if [ -n "${CONTROL:-}" ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -v fn="$FN" -v from="$FROM" -v to="$TO" <<'SQL' || exit 2
select set_config('ctl.fn', :'fn', false), set_config('ctl.from', :'from', false), set_config('ctl.to', :'to', false);
do $$ declare d text := pg_get_functiondef(current_setting('ctl.fn')::regprocedure); begin
  if position(current_setting('ctl.from') in d) = 0 then raise exception 'control: lock line not found'; end if;
  execute replace(d, current_setting('ctl.from'), current_setting('ctl.to'));
end $$;
SQL
  echo "CONTROL: $FN without its row lock"
fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/races/game_court_cancel_race.mjs
