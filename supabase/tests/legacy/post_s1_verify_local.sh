#!/usr/bin/env bash
# Post-S1 verification, rehearsed LOCALLY with the legacy booking doors OPEN (before S1) and CLOSED (after S1).
# Runs the three suites the staging workflow's `verify` action runs (staging_api.mjs, staging_smoke.sh,
# staging_cancel.sh) against the local API (PostgREST over a scratch copy of courtbook_test; supabase/tests/api) and
# the same scratch database. The doors are closed with the EXACT reviewed file S1 runs on staging
# (supabase/recovery/b080_legacy_switch_close.sql). Nothing here can reach staging or live.
# Negative controls (each must make the closed-door run FAIL, proving the checks can fail):
#   old      section A on book_at_desk again (as before this fix) against closed doors: must fail A1 and X (= run #349)
#   nodoor   hold_slot no longer reads the door (body = its core): L2 must fail
# After every run: the door setting is unchanged, and nothing the suites made is left behind.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh          # courtbook_test from this checkout
#   PSQL="sudo -u postgres psql" bash supabase/tests/legacy/post_s1_verify_local.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; status=0
$PSQL -At -d courtbook_test -c "select 1" >/dev/null 2>&1 || { echo "courtbook_test missing: run supabase/tests/run.sh first"; exit 2; }
mkdir -p /tmp/courtbook-api
cleanup() { bash supabase/tests/api/stop.sh >/dev/null 2>&1; rm -f supabase/tests/zz_staging_api_old.mjs; }
trap cleanup EXIT
DBURL="postgresql:///courtbook_api?host=/var/run/postgresql"
LEFT="select (select count(*) from auth.users where email like 'api-%@courtbook.test' or email like 'smoke%@courtbook.test' or id::text like '5a0e000%')
          + (select count(*) from courts where name like 'zz-api-%' or name like 'zz-smoke-%' or name like 'zz-cancel-%')"
up() {   # a fresh API over a fresh copy of courtbook_test, doors set to $1
  bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
  . /tmp/courtbook-api/env
  case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac
  for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
  # the local auth.users shim lacks two columns Supabase's has, which the staging scripts fill in (scratch copy only)
  $PSQL -q -X -d courtbook_api -c "alter table auth.users add column if not exists aud text, add column if not exists role text" >/dev/null
  $PSQL -q -X -d courtbook_api -c "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
  if [ "$1" = closed ]; then
    $PSQL -q -X -d courtbook_api -v ON_ERROR_STOP=1 -1 -f supabase/recovery/b080_legacy_switch_close.sql >/dev/null || { echo "S1 file failed"; exit 2; }
  fi
  $PSQL -q -X -d courtbook_api -c "notify pgrst, 'reload schema'" >/dev/null; sleep 1
  DOOR=$($PSQL -At -X -d courtbook_api -c "select value from app_settings where key = 'legacy_booking'")
  echo "== doors $1: app_settings legacy_booking = $DOOR"
  ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
  SERVICE=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
}
api() {  # $1 = script
  LOCAL_REHEARSAL=1 STAGING_SUPABASE_URL=$API_URL STAGING_ANON_KEY=$ANON STAGING_SERVICE_ROLE_KEY=$SERVICE DB=$DBURL \
    EXPECTED_REF=local LIVE_REF=lgujfbwunokobjxlvpuf APP_URL=http://127.0.0.1:9 node "$1"
}
summary() {  # name, log, rc
  local line; line=$(grep -E "^checks: |^[0-9]+ checks|^  checks|checks, [0-9]+ fail|FAILED:" "$2" | tail -2 | tr '\n' ' ')
  echo "   $1: exit $3 · ${line:-$(tail -1 "$2")}"
}
after() {  # the door unchanged and nothing left
  local d l; d=$($PSQL -At -X -d courtbook_api -c "select value from app_settings where key = 'legacy_booking'"); l=$($PSQL -At -X -d courtbook_api -c "$LEFT")
  if [ "$d" = "$DOOR" ] && [ "$l" = 0 ]; then echo "   after: doors still '$d', nothing left (0)"; else echo "   FAIL after: doors '$d' (was '$DOOR'), left $l"; status=1; fi
}
run_state() {  # open|closed: all three suites must pass
  up "$1"
  for s in api smoke cancel; do
    log=/tmp/courtbook-api/verify_${1}_$s.log
    case $s in api) api supabase/tests/staging_api.mjs >"$log" 2>&1;; smoke) DB=$DBURL bash supabase/tests/staging_smoke.sh >"$log" 2>&1;; cancel) DB=$DBURL bash supabase/tests/staging_cancel.sh >"$log" 2>&1;; esac
    rc=$?; summary "$s" "$log" $rc; [ $rc = 0 ] || { status=1; grep -E "FAIL|not run|skipped" "$log" | head -8 | sed 's/^/      /'; }
    grep -E "not run|skipped|\(S2f|\(B1" "$log" | sed 's/^/      (/; s/$/)/' | head -6
  done
  after
}
control() {  # name: the closed-door run must FAIL
  up closed
  log=/tmp/courtbook-api/verify_control_$1.log
  case $1 in
    old)    # this script with only section A put back on book_at_desk, as before the fix: must fail as run #349 did
            sed 's|const desk = (u, court, s, e, token) => reserve(u, court, s, e, token);|const desk = (u, court, s, e, token) => u.client.rpc("book_at_desk", { p_court: court, p_start: at(s), p_end: at(e), p_token: token });|' \
              supabase/tests/staging_api.mjs > supabase/tests/zz_staging_api_old.mjs
            grep -q 'rpc("book_at_desk", { p_court: court, p_start: at(s), p_end: at(e), p_token: token });$' supabase/tests/zz_staging_api_old.mjs || { echo "   control old not installed"; status=1; return; }
            api supabase/tests/zz_staging_api_old.mjs >"$log" 2>&1; rc=$? ;;
    nodoor) $PSQL -q -X -d courtbook_api -c "create or replace function hold_slot(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid default null)
              returns table (booking_id uuid, payment_id uuid, amount_usd numeric, fee_usd numeric, total_usd numeric, hold_expires_at timestamptz, already boolean) language sql security definer set search_path = public
              as \$\$ select * from hold_slot_core(p_club, p_court, p_start, p_end, p_token) \$\$; notify pgrst, 'reload schema';" >/dev/null 2>&1; sleep 1
            api supabase/tests/staging_api.mjs >"$log" 2>&1; rc=$? ;;
  esac
  if [ $rc != 0 ]; then echo "   control $1: FAILED as it must — $(grep -E "FAILED:|  FAIL " "$log" | head -3 | tr '\n' ' ' | cut -c1-240)"; else echo "   FAIL control $1 passed: the checks could not fail"; status=1; fi
}
run_state open
run_state closed
echo "== negative controls (doors closed)"
control old
control nodoor
echo; [ $status = 0 ] && echo "POST-S1 VERIFY REHEARSAL: PASS" || echo "POST-S1 VERIFY REHEARSAL: FAIL"
exit $status
