#!/usr/bin/env bash
# WS6 seeded booking stress (booking_stress.mjs) on a scratch copy of the local replica, dropped after. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/stress/booking_stress.sh
# SEEDS="7 42 1001" (default), OPS=1000, WORKERS=8. A failing seed is replayed with SEEDS=<seed> OPS=<n> WORKERS=<n>.
# CONTROL=nooverlap: the court overlap constraint dropped on the scratch copy: the overlap invariant must FAIL.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_stress; rc=0
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
[ "${KEEP:-}" = 1 ] || trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
for seed in ${SEEDS:-7 42 1001}; do
  $PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
  if [ "${CONTROL:-}" = nooverlap ]; then
    con=$($PSQL -At -d $DB -c "select conname from pg_constraint where conrelid = 'bookings'::regclass and contype = 'x' limit 1")
    $PSQL -q -d $DB -c "alter table bookings drop constraint $con" >/dev/null || exit 2
    $PSQL -q -d $DB -c "create or replace function reject_booking_over_block() returns trigger language plpgsql as \$f\$ begin return new; end \$f\$" >/dev/null
    echo "CONTROL: bookings without $con"
  fi
  echo "== seed $seed, ${OPS:-1000} operations, ${WORKERS:-8} workers"
  sudo -u postgres env SEED=$seed OPS="${OPS:-1000}" WORKERS="${WORKERS:-8}" OUT="${OUT_DIR:+$OUT_DIR/stress-$seed-${OPS:-1000}.json}" \
    PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/stress/booking_stress.mjs || rc=1
done
exit $rc
