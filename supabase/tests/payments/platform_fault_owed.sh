#!/usr/bin/env bash
# 0114 platform fault and owed-back visibility (platform_fault_owed.mjs) on its own scratch database built from this checkout's migrations,
# dropped after. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/payments/platform_fault_owed.sh
# CONTROL=1: settle_payment_on_cancel keeps the fee for the 'platform' cause (the defect 0114 fixes); T2 and P1 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
DB=courtbook_pfault
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 2; }
done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/fixtures/legacy_shims.sql >/dev/null || exit 2   # WS9: the accepted-price test shims
[ "${LEGACY_CLOSED:-}" = 1 ] && { $PSQL -q -d $DB -c "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null || exit 2; }
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
if [ -n "${CONTROL:-}" ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 <<'SQL' || { echo "CONTROL: setup failed"; exit 2; }
do $$ declare d text := pg_get_functiondef('settle_payment_on_cancel(uuid,text)'::regprocedure); begin
  if position('if p_cause = ''platform'' then' in d) = 0 then raise exception 'control: platform branch not found'; end if;
  execute replace(replace(d, 'if p_cause not in (''club'', ''platform'') then return false; end if;', 'if p_cause <> ''club'' then return false; end if;'),
                  'p_cause in (''club'', ''platform'') or', 'p_cause = ''club'' or');
end $$;
SQL
  echo "CONTROL: the platform cause keeps the fee"
fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" \
  node supabase/tests/payments/platform_fault_owed.mjs > /tmp/platform_fault_owed.out 2>&1; rc=$?
cat /tmp/platform_fault_owed.out
if [ -n "${CONTROL:-}" ]; then
  if [ $rc -ne 0 ] && grep -q "^FAIL  T2 " /tmp/platform_fault_owed.out && grep -q "^FAIL  P1 " /tmp/platform_fault_owed.out && grep -qE "^[0-9]+ ok, [0-9]+ failed$" /tmp/platform_fault_owed.out; then
    echo "CONTROL: PASS (the fee kept on a MatchSlot failure is detected)"; exit 0; fi
  echo "CONTROL: FAIL"; exit 1
fi
[ $rc -eq 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL"; exit $rc
