#!/usr/bin/env bash
# Adversarial booking and payment suite (adversarial_m12.mjs) on its own scratch database built from this checkout's
# migrations, dropped after. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/races/adversarial_m12.sh
# CONTROL=1 removes 0108's two protections and expects exactly S16/S16b to fail (proves the suite detects the defect).
#   0109 (formerly 0098) redefines the same two functions WITH 0108's checks, so skipping 0108 alone no longer removed
#   them (found in the port, 3 Dec: the control had stopped working on the reviewed M12 head too). The control now
#   skips 0108 and also takes the two checks out of the functions as they finally stand.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
DB=courtbook_adversarial
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  [ -n "${CONTROL:-}" ] && [[ "$(basename "$f")" == 0108_* ]] && { echo "CONTROL: skipping $f"; continue; }
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 2; }
done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/fixtures/legacy_shims.sql >/dev/null || exit 2   # WS9: the accepted-price test shims
[ "${LEGACY_CLOSED:-}" = 1 ] && { $PSQL -q -d $DB -c "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null || exit 2; }
if [ -n "${CONTROL:-}" ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 <<'SQL' || { echo "CONTROL: could not remove the protections"; exit 2; }
do $$ declare d text; begin
  d := pg_get_functiondef('start_payment_attempt(uuid,uuid)'::regprocedure);
  if position('if deletion_requested(v_player) then raise exception ''account_closed''; end if;' in d) = 0 then raise exception 'control: start_payment_attempt check not found'; end if;
  execute replace(d, 'if deletion_requested(v_player) then raise exception ''account_closed''; end if;', '');
  d := pg_get_functiondef('record_attempt_result(uuid,text,text,numeric,text)'::regprocedure);
  if position('elsif p.status = ''pending'' and b.status = ''pending'' and deletion_requested(b.player_id) then' in d) = 0 then raise exception 'control: record_attempt_result check not found'; end if;
  execute replace(d, 'elsif p.status = ''pending'' and b.status = ''pending'' and deletion_requested(b.player_id) then', 'elsif false then');
end $$;
SQL
  echo "CONTROL: 0108's closed-account checks removed from start_payment_attempt and record_attempt_result"
fi
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" \
  node supabase/tests/races/adversarial_m12.mjs > /tmp/adversarial_m12.out 2>&1; rc=$?
cat /tmp/adversarial_m12.out
if [ -n "${CONTROL:-}" ]; then
  if [ $rc -ne 0 ] && grep -q "^FAIL  S16:" /tmp/adversarial_m12.out && grep -q "^FAIL  S16b:" /tmp/adversarial_m12.out \
     && [ "$(grep -c '^FAIL' /tmp/adversarial_m12.out)" = 2 ]; then echo "CONTROL: PASS (exactly S16 and S16b fail without 0108)"; exit 0; fi
  echo "CONTROL: FAIL (expected exactly S16 and S16b to fail)"; exit 1
fi
[ $rc -eq 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL"; exit $rc
