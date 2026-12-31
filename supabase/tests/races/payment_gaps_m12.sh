#!/usr/bin/env bash
# Payment gap tests (payment_gaps_m12.mjs) on their own scratch database built from this checkout's migrations,
# dropped after. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/races/payment_gaps_m12.sh
# CONTROL=1: settle_payment_on_cancel is replaced by one that never makes a fee refund obligation; P1 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
DB=courtbook_payment_gaps
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 2; }
done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/fixtures/legacy_shims.sql >/dev/null || exit 2   # WS9: the accepted-price test shims
[ "${LEGACY_CLOSED:-}" = 1 ] && { $PSQL -q -d $DB -c "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null || exit 2; }
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
if [ -n "${CONTROL:-}" ]; then   # the protection P1 relies on, removed: a club-caused cancellation keeps the fee
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "create or replace function settle_payment_on_cancel(p_booking uuid, p_cause text) returns boolean
    language plpgsql security definer set search_path = public as \$\$ begin
      update payments set status = 'expired' where booking_id = p_booking and status = 'pending'; return false; end \$\$;" >/dev/null || exit 2
  echo "CONTROL: settle_payment_on_cancel never owes a fee back"
fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" \
  node supabase/tests/races/payment_gaps_m12.mjs > /tmp/payment_gaps_m12.out 2>&1; rc=$?
cat /tmp/payment_gaps_m12.out
if [ -n "${CONTROL:-}" ]; then
  if [ $rc -ne 0 ] && grep -q "^FAIL  P1:" /tmp/payment_gaps_m12.out && ! grep -q "^FAIL  P2:" /tmp/payment_gaps_m12.out; then
    echo "CONTROL: PASS (P1 fails without the fee refund rule; P2 unaffected)"; exit 0; fi
  echo "CONTROL: FAIL (expected P1, and not P2, to fail)"; exit 1
fi
[ $rc -eq 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL"; exit $rc
