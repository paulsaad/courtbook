#!/usr/bin/env bash
# DRAFT my_unfinished_payments (unfinished_payments.mjs) and its controls, on a scratch copy of courtbook_test. LOCAL / CI ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/payments136/unfinished_payments.sh
# Controls, each must FAIL on the named case: pending bookings only (S4); no inconsistent states (I2); any caller (O1).
set -u; cd "$(dirname "$0")/../../.."; PSQL=${PSQL:-psql}; T=courtbook_unf; F=supabase/drafts/136-unfinished-payments/my_unfinished_payments.sql
trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
run() {   # name, sed expression for the draft ("" = as it is)
  $PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template courtbook_test" >/dev/null 2>&1 || exit 2
  sed -E "${2:-s/^$//}" $F > /tmp/unf.sql; [ -z "${2:-}" ] || ! cmp -s /tmp/unf.sql $F || { echo "CONTROL $1 changed nothing"; exit 2; }
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f /tmp/unf.sql >/dev/null || exit 2
  sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$T?host=/var/run/postgresql" sh -c 'd=$(mktemp -d); cat > $d/t.mjs; node $d/t.mjs; r=$?; rm -rf $d; exit $r' < supabase/tests/payments136/unfinished_payments.mjs > /tmp/unf-$1.out 2>&1
}
run asis; rc=$?; cat /tmp/unf-asis.out; [ $rc = 0 ] || exit 1
bad=0
must() { run "$1" "$2" && { echo "CONTROL $1: passed, but must fail"; bad=1; }; if grep -q "^FAIL  $3" /tmp/unf-$1.out; then echo "CONTROL $1: caught at $3"; else echo "CONTROL $1 NOT CAUGHT at $3"; tail -5 /tmp/unf-$1.out; bad=1; fi; }
must pendingonly "s/when a\.n_un > 0 then 'unsettled'/when false then 'unsettled'/" "S4"
must unexplained "s/when b\.status = 'pending' and \(p\.id is null .*$/when false then null/" "I2"
must anyone "s/where b\.player_id = auth\.uid\(\)\) x/) x/" "O1"
exit $bad
