#!/usr/bin/env bash
# WS12 (11 Dec): N = 2, 5, 10 clients per scenario with proven lock ordering; database invariants after every round.
# Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/contention.sh
#   CONTROL=noexcl     the court exclusion constraint dropped in the copy   (does the court lock alone still hold?)
#   CONTROL=nodedupe   staff_book_req never finds an earlier request        → C4 must FAIL
#   CONTROL=noadvisory staff_book_req without its per-request advisory lock → C4 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_contention
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
case "${CONTROL:-}" in
  "") ;;
  noexcl)   mutate_sql $T noexcl "alter table bookings drop constraint no_double_booking_court" "select not exists (select 1 from pg_constraint where conname = 'no_double_booking_court')";;
  nodedupe|noadvisory)
    def=$($PSQL -X -At -d $T -c "select pg_get_functiondef('staff_book_req'::regproc)")
    if [ "$CONTROL" = nodedupe ]; then mut=$(printf '%s' "$def" | sed 's/^  if found then$/  if false then/'); else mut=$(printf '%s' "$def" | grep -v "perform pg_advisory_xact_lock(hashtextextended('staff_book_req:'"); fi
    mutate_text $T $CONTROL "$def" "$mut";;
  *) echo "unknown CONTROL"; exit 2;;
esac
mutation_required
sudo -u postgres env CDB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/club090/contention.mjs
