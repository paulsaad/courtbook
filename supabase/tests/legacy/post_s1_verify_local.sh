#!/usr/bin/env bash
# Post-S1 verification, rehearsed LOCALLY (review of #430/#431, 11 Dec). Runs the three suites of the staging workflow's
# `verify` action (staging_api.mjs, staging_smoke.sh, staging_cancel.sh) against the local API (PostgREST over a
# scratch copy of courtbook_test; supabase/tests/api) and the same scratch database. Nothing here can reach staging.
#
#   formal   doors CLOSED by the exact reviewed S1 file, EXPECT_DOORS=closed (the default, as the workflow runs it)
#   compat   doors OPEN, EXPECT_DOORS=open: the open-door compatibility sections, kept for local use only
# After every run: the door setting unchanged, nothing left by the suites, every public function and every row outside
# the suites' fixtures identical (the suites check this themselves, U1 and F1; here it is checked again from outside
# over the whole database: clubs, courts, prices, blocks, staff, bookings, payments, credits, accounts, settings).
#
# Negative controls: each must FAIL with EXACTLY the named checks (any other failure, or a setup failure, means the
# control did not run as intended and the rehearsal fails):
#   unexpected_open  doors open, formal run (EXPECT_DOORS=closed): every suite stops at D0 and writes nothing
#   old              api section A back on book_at_desk (as before #430), doors closed      → A1, X (= run #349)
#   nodoor           hold_slot no longer reads the door (body = its core), doors closed      → L2, L3
#   plant_<what>     a planted change the suite must report, after its clean-up, each run on every suite (doors closed):
#                      club, hold, booking, payment, setting → exactly U1 (unrelated rows); function → exactly F1;
#                      door (doors reopened) → exactly D9 and U1 (the door is a setting, so U1 sees it too)
#   overload         (moved here from staging_api B1m: it creates a function, which staging verification must never do)
#                    doors open, a second 4-argument hold_slot added: the website's 4-argument call is refused as
#                    ambiguous (PGRST203), so B1 can fail; then the overload is dropped
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
#   PSQL="sudo -u postgres psql" bash supabase/tests/legacy/post_s1_verify_local.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; status=0
$PSQL -At -d courtbook_test -c "select 1" >/dev/null 2>&1 || { echo "courtbook_test missing: run supabase/tests/run.sh first"; exit 2; }
mkdir -p /tmp/courtbook-api
cleanup() { bash supabase/tests/api/stop.sh >/dev/null 2>&1; rm -f supabase/tests/zz_staging_api_old.mjs supabase/tests/zz_planted.mjs supabase/tests/zz_planted.sh; }
trap cleanup EXIT
DBURL="postgresql:///courtbook_api?host=/var/run/postgresql"
S() { $PSQL -At -X -d courtbook_api -c "$1"; }
LEFT="select (select count(*) from auth.users where email like 'api-%@courtbook.test' or email like 'smoke%@courtbook.test' or email like 'cancel%@courtbook.test')
          + (select count(*) from clubs where slug like 'zz-%-club') + (select count(*) from courts where name like 'zz-api-%' or name like 'zz-smoke-%' or name like 'zz-cancel-%')"
# the whole database outside the fixtures, from outside the suites (fixture rows are removed by then, so: everything)
WHOLE="select md5(concat_ws('|',
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from clubs t),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from courts t),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from price_rules t),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from blocks t),
  (select md5(coalesce(string_agg(t::text, ',' order by club_id, profile_id), '')) from club_staff t),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from bookings t),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from payments t),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from credit_transactions t),
  (select md5(coalesce(string_agg(id::text, ',' order by id), '')) from auth.users),
  (select md5(coalesce(string_agg(t::text, ',' order by key), '')) from app_settings t)))"
FUNCS="select md5(coalesce(string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') || ':' || p.prosecdef::text
  || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ','), ''), '|' order by p.oid::regprocedure::text), '')) || '/' || count(*)
  from pg_proc p where p.pronamespace = 'public'::regnamespace"
plant_sql() {   # one planted change outside the suites' fixtures, on rows the seed has (3 clubs, 2 holds, 22 bookings, 8 payments)
  case $1 in
    club)     echo "update clubs set name = name || ' (planted)' where slug = 'batroun'" ;;
    hold)     echo "update bookings set status = 'expired' where id = (select id from bookings where status = 'pending' and club_id = (select id from clubs where slug = 'batroun') order by id limit 1)" ;;
    booking)  echo "update bookings set status = 'cancelled' where id = (select id from bookings where status = 'confirmed' and club_id = (select id from clubs where slug = 'batroun') order by id limit 1)" ;;
    payment)  echo "update payments set note = coalesce(note, '') || ' (planted)' where id = (select id from payments where club_id = (select id from clubs where slug = 'batroun') order by id limit 1)" ;;
    setting)  echo "insert into app_settings (key, value) values ('zz_planted', '1')" ;;
    function) echo "create function public.zz_planted() returns int language sql as 'select 1'" ;;
    door)     echo "update app_settings set value = 'allowed' where key = 'legacy_booking'" ;;
  esac
}
up() {   # a fresh API over a fresh copy of courtbook_test, doors $1 (open|closed)
  bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
  . /tmp/courtbook-api/env
  case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac
  for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
  # the local auth.users shim lacks two columns Supabase's has, which the staging scripts fill in (scratch copy only)
  S "alter table auth.users add column if not exists aud text, add column if not exists role text" >/dev/null
  S "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
  if [ "$1" = closed ]; then
    $PSQL -q -X -d courtbook_api -v ON_ERROR_STOP=1 -1 -f supabase/recovery/b080_legacy_switch_close.sql >/dev/null || { echo "S1 file failed"; exit 2; }
  fi
  S "notify pgrst, 'reload schema'" >/dev/null; sleep 1
  DOOR=$(S "select value from app_settings where key = 'legacy_booking'")
  ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
  SERVICE=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
  W0=$(S "$WHOLE"); F0=$(S "$FUNCS")
}
suite() {  # suite expect log
  case $1 in
    api) LOCAL_REHEARSAL=1 EXPECT_DOORS=$2 STAGING_SUPABASE_URL=$API_URL STAGING_ANON_KEY=$ANON STAGING_SERVICE_ROLE_KEY=$SERVICE DB=$DBURL \
           EXPECTED_REF=local LIVE_REF=lgujfbwunokobjxlvpuf APP_URL=http://127.0.0.1:9 node "${API_SCRIPT:-supabase/tests/staging_api.mjs}" >"$3" 2>&1 ;;
    smoke) EXPECT_DOORS=$2 DB=$DBURL bash supabase/tests/staging_smoke.sh >"$3" 2>&1 ;;
    cancel) EXPECT_DOORS=$2 DB=$DBURL bash supabase/tests/staging_cancel.sh >"$3" 2>&1 ;;
  esac
}
failed_ids() { grep -oE "^ *FAIL +[A-Za-z][A-Za-z0-9-]*" "$1" | awk '{print $2}' | sort -u | paste -sd, -; }
integrity() {  # after a run: doors unchanged, nothing left, whole database and functions identical
  local d l w f; d=$(S "select value from app_settings where key = 'legacy_booking'"); l=$(S "$LEFT"); w=$(S "$WHOLE"); f=$(S "$FUNCS")
  if [ -n "$f" ] && [ -n "$w" ] && [ "$d" = "$DOOR" ] && [ "$l" = 0 ] && [ "$w" = "$W0" ] && [ "$f" = "$F0" ]; then echo "   integrity: doors still '$d', nothing left, whole database identical, functions identical ($f)"
  else echo "   FAIL integrity: doors '$d' (was '$DOOR'), left $l, database ${W0:0:8}→${w:0:8}, functions ${F0:0:8}→${f:0:8}"; status=1; fi
}
run_state() {  # open|closed: every suite passes with the matching expectation
  local exp=$([ "$1" = closed ] && echo closed || echo open)
  up "$1"; echo "== doors $1 (legacy_booking = $DOOR), EXPECT_DOORS=$exp"
  for s in api smoke cancel; do
    log=/tmp/courtbook-api/verify_${1}_$s.log; suite $s $exp "$log"; rc=$?
    n=$(grep -E "^checks: " "$log" | tail -1)
    if [ $rc = 0 ] && [ -z "$(failed_ids "$log")" ]; then echo "   $s: pass · $n"; else echo "   FAIL $s: exit $rc · $n · failed [$(failed_ids "$log")]"; status=1; fi
    grep -E "not run|\(B1–B3|\(S2f" "$log" | sed 's/^ */      (/; s/$/)/' | head -4
  done
  integrity
}
control() {  # name doors expect suite expected-failed-ids
  up "$2"
  local log=/tmp/courtbook-api/verify_control_$1.log got
  case $1 in
    old) sed 's|const desk = (u, court, s, e, token) => reserve(u, court, s, e, token);|const desk = (u, court, s, e, token) => u.client.rpc("book_at_desk", { p_court: court, p_start: at(s), p_end: at(e), p_token: token });|' \
           supabase/tests/staging_api.mjs > supabase/tests/zz_staging_api_old.mjs
         grep -q 'rpc("book_at_desk", { p_court: court, p_start: at(s), p_end: at(e), p_token: token });$' supabase/tests/zz_staging_api_old.mjs || { echo "   FAIL control old not installed"; status=1; return; }
         API_SCRIPT=supabase/tests/zz_staging_api_old.mjs suite api "$3" "$log" ;;
    nodoor) S "create or replace function hold_slot(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid default null)
              returns table (booking_id uuid, payment_id uuid, amount_usd numeric, fee_usd numeric, total_usd numeric, hold_expires_at timestamptz, already boolean)
              language sql security definer set search_path = public as \$\$ select * from hold_slot_core(p_club, p_court, p_start, p_end, p_token) \$\$;
              notify pgrst, 'reload schema';" >/dev/null; sleep 1; F0=$(S "$FUNCS")
            suite api "$3" "$log" ;;
    plant_*) local sqlp; sqlp=$(plant_sql "${1#plant_}"); rm -f supabase/tests/zz_planted.mjs supabase/tests/zz_planted.sh
         case $4 in   # the planted change runs right after the suite's own final clean-up, before its final checks
           api) sed "/^} finally {\$/{n;a\  sql(\`$sqlp\`);
}" supabase/tests/staging_api.mjs > supabase/tests/zz_planted.mjs
                grep -qF "sql(\`$sqlp\`);" supabase/tests/zz_planted.mjs || { echo "   FAIL control $1 ($4) not installed"; status=1; return; }
                API_SCRIPT=supabase/tests/zz_planted.mjs suite api "$3" "$log" ;;
           *)   sed "/^check admin \"Z1 /i q admin \"$sqlp\" >/dev/null" supabase/tests/staging_$4.sh > supabase/tests/zz_planted.sh
                grep -qF "q admin \"$sqlp\"" supabase/tests/zz_planted.sh || { echo "   FAIL control $1 ($4) not installed"; status=1; return; }
                EXPECT_DOORS=$3 DB=$DBURL bash supabase/tests/zz_planted.sh >"$log" 2>&1 ;;
         esac ;;
    *) suite "$4" "$3" "$log" ;;
  esac
  got=$(failed_ids "$log")
  if [ "$got" = "$5" ]; then echo "   control $1 ($4): failed exactly [$got], as it must"
  else echo "   FAIL control $1 ($4): expected exactly [$5], failed [$got]"; tail -4 "$log" | sed 's/^/      /'; status=1; fi
  [ "$1" = unexpected_open ] && { grep -q "stopping before any write" "$log" && echo "      (stopped before any write)" || { echo "   FAIL control $1: did not stop before writing"; status=1; }; integrity; }
}
run_state closed
run_state open
echo "== negative controls"
for s in api smoke cancel; do control unexpected_open open closed $s D0; done
for s in api smoke cancel; do
  for w in club hold booking payment setting; do control plant_$w closed closed $s U1; done
  control plant_function closed closed $s F1
  control plant_door closed closed $s D9,U1
done
control old closed closed api A1,X
control nodoor closed closed api L2,L3
# overload (B1m, local only): doors open; a second 4-argument hold_slot makes the website's call ambiguous
up open
S "create function public.hold_slot(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz) returns table (booking_id uuid) language sql as \$\$ select null::uuid \$\$; notify pgrst, 'reload schema';" >/dev/null; sleep 2
TOK=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ sub: "5a0e0001-0000-4000-8000-000000000001", role: "authenticated" }))')
code=$(curl -s -X POST "$API_URL/rest/v1/rpc/hold_slot" -H "apikey: $ANON" -H "Authorization: Bearer $TOK" -H "content-type: application/json" \
  -d '{"p_club":"00000000-0000-0000-0000-000000000000","p_court":"00000000-0000-0000-0000-000000000000","p_start":"2030-01-01T10:00:00Z","p_end":"2030-01-01T11:00:00Z"}' | grep -oE '"code":"[A-Z0-9]+"')
S "drop function public.hold_slot(uuid, uuid, timestamptz, timestamptz); notify pgrst, 'reload schema';" >/dev/null
if [ "$code" = '"code":"PGRST203"' ]; then echo "   control overload: the website's 4-argument call is refused as ambiguous ($code), so B1 can fail; overload dropped"
else echo "   FAIL control overload: got [$code]"; status=1; fi
echo; [ $status = 0 ] && echo "POST-S1 VERIFY REHEARSAL: PASS" || echo "POST-S1 VERIFY REHEARSAL: FAIL"
exit $status
