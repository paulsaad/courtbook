#!/usr/bin/env bash
# Deterministic synthetic data (campaign WS5) into a LOCAL SCRATCH database.
#   PSQL="sudo -u postgres psql" bash supabase/tools/synth/generate.sh small|busy|stress [database] [seed] [base date]
# The base date (default tomorrow) is the first day of bookings. It must be in the future for the data to be the same
# whenever it is generated: a start already past at generation time is left out.
# The database (default courtbook_synth) is created from courtbook_test (supabase/tests/run.sh) unless KEEP=1 and it
# exists. Prints the counts and a checksum (checksum.sql): the same preset, seed and base date give the same checksum.
#
# REFUSED (exit 2), whatever is asked:
#   * a server that is not this machine (socket or loopback only);
#   * a database whose name is not courtbook_<something>, or that names staging, production, prod or live;
#   * a database with Supabase's hosted roles (supabase_admin, supabase_auth_admin): a real Supabase project;
#   * a database with more than 50 accounts that are not this generator's or the local test seed's (real people).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; PRESET=${1:-}; DB=${2:-courtbook_synth}; SEED=${3:-42}; BASE=${4:-$(date -u -d tomorrow +%F)}
case "$PRESET" in
  small)  P="-v clubs=3   -v courts=4 -v players=40   -v staff_per_club=2 -v coaches=3   -v days=7  -v occupancy=35 -v fee_clubs=3 -v paid=4  -v games=10   -v messages=40";;
  busy)   P="-v clubs=20  -v courts=6 -v players=400  -v staff_per_club=3 -v coaches=20  -v days=14 -v occupancy=70 -v fee_clubs=5 -v paid=10 -v games=120  -v messages=1200";;
  stress) P="-v clubs=500 -v courts=6 -v players=5000 -v staff_per_club=2 -v coaches=100 -v days=7  -v occupancy=50 -v fee_clubs=10 -v paid=6 -v games=2000 -v messages=20000";;
  *) echo "usage: generate.sh small|busy|stress [database] [seed] [base date]"; exit 2;;
esac
case "$DB" in courtbook_*) ;; *) echo "refusing: '$DB' is not a courtbook_ scratch database"; exit 2;; esac
echo "$DB" | grep -qiE 'stag|prod|live' && { echo "refusing: '$DB' names a real environment"; exit 2; }
echo "$SEED" | grep -qE '^[0-9]{1,9}$' || { echo "seed: 1-9 digits"; exit 2; }
echo "$BASE" | grep -qE '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' || { echo "base date: YYYY-MM-DD"; exit 2; }
guard() {   # $1 = database to inspect
  local where hosted others
  where=$($PSQL -At -X -d "$1" -c "select coalesce(host(inet_server_addr()), 'local-socket')" 2>/dev/null) || { echo "cannot connect to $1"; exit 2; }
  case "$where" in local-socket|127.0.0.1|::1) ;; *) echo "refusing: $1 is on $where (this machine only)"; exit 2;; esac
  hosted=$($PSQL -At -X -d "$1" -c "select count(*) from pg_roles where rolname in ('supabase_admin', 'supabase_auth_admin')")
  [ "$hosted" = 0 ] || { echo "refusing: $1 has Supabase's hosted roles (a real project)"; exit 2; }
  others=$($PSQL -At -X -d "$1" -c "select count(*) from auth.users where id::text not like '5ee%' and coalesce(phone, '') not like '+9617%'" 2>/dev/null || echo 0)
  [ "$others" -le 50 ] || { echo "refusing: $1 holds $others accounts that are not test accounts"; exit 2; }
}
if [ "${KEEP:-}" = 1 ] && $PSQL -At -X -d "$DB" -c "select 1" >/dev/null 2>&1; then guard "$DB"
else
  guard courtbook_test
  $PSQL -q -X -d postgres -c "drop database if exists $DB" -c "create database $DB template courtbook_test" >/dev/null 2>&1 || { echo "needs courtbook_test (supabase/tests/run.sh)"; exit 2; }
  guard "$DB"
fi
start=$(date +%s)
$PSQL -q -X -d "$DB" -v ON_ERROR_STOP=1 $P -v seed="$SEED" -v base="$BASE" -f supabase/tools/synth/generate.sql >/tmp/synth_$DB.log 2>&1 || { tail -15 /tmp/synth_$DB.log; exit 1; }
echo "generated $PRESET (seed $SEED, base $BASE) into $DB in $(( $(date +%s) - start )) s"
$PSQL -X -q -At -F' ' -d "$DB" -f supabase/tools/synth/checksum.sql
