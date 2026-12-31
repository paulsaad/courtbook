#!/usr/bin/env bash
# WS5 (overnight 14 Dec): adversarial booking + desk money cases (booking_safety_ws5.mjs). Scratch copy of club090.
# LOCAL ONLY.  PSQL="sudo -u postgres psql" bash supabase/tests/club090/booking_safety_ws5.sh
#   CONTROL=noquote      the accepted-price comparison always equal → B2 must FAIL
#   CONTROL=nopaydedupe  record_reception_payment never finds an earlier request → B6 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_ws5
. supabase/tests/lib/mutate.sh
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
case "${CONTROL:-}" in
  "") ;;
  noquote)
    def=$($PSQL -X -At -d $T -c "select pg_get_functiondef('reserve_quoted'::regproc)")
    mutate_text $T noquote "$def" "$(printf '%s' "$def" | sed 's/ or not quote_money_equal(v_rec, p_quote) then/ or false then/')";;
  nopaydedupe)
    def=$($PSQL -X -At -d $T -c "select pg_get_functiondef('record_reception_payment'::regproc)")
    mutate_text $T nopaydedupe "$def" "$(printf '%s' "$def" | sed 's/where club_id = b.club_id and request_id = p_request;/where false;/g')";;
  *) echo "unknown CONTROL"; exit 2;;
esac
mutation_required
sudo -u postgres env CDB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/club090/booking_safety_ws5.mjs
