#!/usr/bin/env bash
# Duplicate-payment protection between two devices (duplicate_payment_devices.mjs) on scratch databases built from this
# checkout's migrations, with its negative controls. LOCAL / CI ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/races/duplicate_payment_devices.sh
# Runs, in order: asis, wide (both must pass), nolock, nothing (both must FAIL, and on exactly the named cases).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; B=courtbook_dup_base; T=courtbook_dup
drop() { $PSQL -q -d postgres -c "drop database if exists $T with (force)" -c "drop database if exists $B with (force)" >/dev/null 2>&1; }
drop; trap drop EXIT
$PSQL -q -d postgres -c "create database $B" >/dev/null || exit 2
$PSQL -q -d $B -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  $PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/dup.err || { echo "MIGRATION FAILED: $f"; grep -m2 ERROR /tmp/dup.err; exit 2; }
done
$PSQL -q -d $B -v ON_ERROR_STOP=1 -f supabase/tests/fixtures/legacy_shims.sql >/dev/null || exit 2
$PSQL -q -d $B -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
variant() {
  $PSQL -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $B" >/dev/null || exit 2
  cat supabase/tests/races/duplicate_payment_devices.mjs | sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$T?host=/var/run/postgresql" VARIANT="$1" \
    sh -c 'd=$(mktemp -d); cat > $d/t.mjs; node $d/t.mjs; r=$?; rm -rf $d; exit $r' > "/tmp/dup-$1.out" 2>&1; local rc=$?
  cat "/tmp/dup-$1.out"; echo; return $rc
}
bad=0
for v in asis wide; do variant $v && grep -q "^duplicate payment ($v): .* 0 failed" /tmp/dup-$v.out || { echo "RESULT $v: FAIL"; bad=1; }; done
must() { grep -q "^FAIL  $2" "/tmp/dup-$1.out" || { echo "CONTROL $1: did not fail on: $2"; bad=1; }; }
holds() { grep -q "^ok    $2" "/tmp/dup-$1.out" || { echo "CONTROL $1: unexpectedly failed (or never ran): $2"; bad=1; }; }
variant nolock && bad=1
must nolock "P1 two devices, two keys"; must nolock "P1 forced"; holds nolock "P1 never two live attempts"; holds nolock "P2 a start while the other device's attempt is open"; holds nolock "E1 "; holds nolock "E2 "
variant nothing && bad=1
must nothing "P1 two devices, two keys"; must nothing "P1 never two live attempts"; must nothing "E1 "; must nothing "E2 "; must nothing "L2 afterwards"
[ $bad = 0 ] && echo "RESULT: PASS (asis and wide pass; without the locks the refusals break; without locks and unique rules the player pays twice)" || echo "RESULT: FAIL"
exit $bad
