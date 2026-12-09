#!/usr/bin/env bash
# Idempotency keys and the upcoming limit under real concurrency (idempotency_limits.mjs) on a scratch copy of the local replica, dropped after.
# LOCAL ONLY.  PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/races/booking_races.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_idem
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
# CONTROL=1: book_at_desk_core (0133) without its lock on the player's profile row (the one line "perform 1 from profiles
# where id = v_player for no key update", 9 Dec), to show the suite sees the defect (K4 must fail: the limit is exceeded)
if [ -n "${CONTROL:-}" ]; then
  def=$($PSQL -At -d $DB -c "select pg_get_functiondef('public.book_at_desk_core(uuid,timestamptz,timestamptz,uuid)'::regprocedure)")
  echo "$def" | grep -c "from profiles where id = v_player for no key update" | grep -qx 1 || { echo "CONTROL: the profile lock line was not found"; exit 2; }
  echo "$def" | grep -v "from profiles where id = v_player for no key update" | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL: book_at_desk without the profile lock"
fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/races/idempotency_limits.mjs
