#!/usr/bin/env bash
# Browser journeys (Chrome) against the real website build and the real database API: the staff calendar
# (staff_calendar.mjs), a new player's first booking (player_booking.mjs), finding players (games.mjs), the 0.8.0 read
# rules (read_rules.mjs: marks only what was on screen) and 0130 price acceptance (price_acceptance.mjs), on one build.
# LOCAL ONLY: a scratch copy of courtbook_test behind PostgREST (supabase/tests/api/start.sh), a minimal local stand-in
# for Supabase Auth's user endpoint (in supabase/tests/api/proxy.mjs), and `next build` + `next start` on 127.0.0.1.
# Nothing here can reach staging or live: the website is built with the local API's URL and keys only.
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh                       # courtbook_test, once
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules bash supabase/tests/web_e2e/run.sh
# Needs: npm ci (next, @supabase/ssr), playwright-core in PW_MODULE (outside the repository), Chrome (CHROME, default
# /usr/bin/google-chrome).
# WITH_CONTROL=1: after both journeys pass, each runs again with the function it books through taken away from signed-in
# users in the scratch database (staff_book for the desk, book_at_desk for the player, join_match for the joiner): each
# must then FAIL at that step (S2a, P4a, G2), which shows that it really drives the website end to end.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
PORT=${WEB_PORT:-3100}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome}
[ -d "$PW_MODULE/playwright-core" ] || { echo "playwright-core not found in $PW_MODULE (npm install playwright-core there)"; exit 2; }
[ -x "$CHROME" ] || { echo "Chrome not found at $CHROME"; exit 2; }
$PSQL -At -d courtbook_test -c "select 1" >/dev/null 2>&1 || { echo "courtbook_test missing: run supabase/tests/run.sh first"; exit 2; }

mkdir -p /tmp/courtbook-api
bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
WEBPID=
cleanup() { [ -n "$WEBPID" ] && { pkill -P "$WEBPID" 2>/dev/null; kill "$WEBPID" 2>/dev/null; }; bash supabase/tests/api/stop.sh >/dev/null 2>&1; }
trap cleanup EXIT
. /tmp/courtbook-api/env
# PostgREST may still be loading its schema cache (503) right after start: wait for a real answer, up to 60 s
for i in $(seq 1 120); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5
done
[ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] \
  || { echo "local API did not answer"; cat /tmp/courtbook-api/start.log; tail -30 /tmp/courtbook-api/pgrst.log; exit 2; }
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac

# fixtures in the scratch API database: a staff member at the demo club, a player, a brand-new player (no age, name or
# phone yet), a second club (not theirs); the demo club books at the desk, as every pilot club does
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 <<'SQL' >/dev/null || { echo "fixtures failed"; exit 2; }
insert into auth.users (id, email) values ('e2e00000-0000-4000-8000-000000000001', 'desk@e2e.test'),
                                         ('e2e00000-0000-4000-8000-000000000002', 'player@e2e.test'),
                                         ('e2e00000-0000-4000-8000-000000000003', 'new@e2e.test'),
                                         ('e2e00000-0000-4000-8000-000000000004', 'new2@e2e.test'),   -- the player control's own new player
                                         ('e2e00000-0000-4000-8000-000000000005', 'organiser@e2e.test'),
                                         ('e2e00000-0000-4000-8000-000000000006', 'joiner@e2e.test'),
                                         ('e2e00000-0000-4000-8000-000000000007', 'outsider@e2e.test'),
                                         ('e2e00000-0000-4000-8000-000000000008', 'joiner2@e2e.test'),   -- the games control's joiner
                                         ('e2e00000-0000-4000-8000-000000000009', 'noname@e2e.test'),    -- 18+, no name yet (G7)
                                         ('e2e00000-0000-4000-8000-000000000010', 'undeclared@e2e.test'); -- no age answer yet (P9)
update clubs set payment_mode = 'at_desk' where slug = 'batroun';
update profiles set name = 'Desk Tester' where id = 'e2e00000-0000-4000-8000-000000000001';
update profiles set name = 'Rana Player', phone = '+96170000002' where id = 'e2e00000-0000-4000-8000-000000000002';
insert into club_staff (club_id, profile_id) select id, 'e2e00000-0000-4000-8000-000000000001' from clubs where slug = 'batroun';
-- with 0.9.0 club roles (0140), the existing desk member is a manager, as 0140's migration rule makes every member
-- that exists when it runs (on 0.8.0 this changes nothing: no club_access_log)
update club_staff set role = 'manager' where profile_id = 'e2e00000-0000-4000-8000-000000000001' and to_regclass('public.club_access_log') is not null;
insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes)
  values ('Other Club', 'other-club-e2e', 30, 6, '08:00', '23:00', 60, 120);
-- the games journey: three players who have confirmed 18+ and set a padel level (the joiner has not yet agreed to the
-- community rules: the journey's first chat message asks for that)
update profiles set name = 'Omar Organiser', phone = '+96171000005' where id = 'e2e00000-0000-4000-8000-000000000005';
update profiles set name = 'Joe Joiner', phone = '+96171000006' where id = 'e2e00000-0000-4000-8000-000000000006';
update profiles set name = 'Olga Outsider', phone = '+96171000007' where id = 'e2e00000-0000-4000-8000-000000000007';
update profiles set name = 'Jad Joiner', phone = '+96171000008' where id = 'e2e00000-0000-4000-8000-000000000008';
select set_config('request.jwt.claim.sub', id::text, false), confirm_age(true, 'web'), set_player_level('padel', 4)
  from unnest(array['e2e00000-0000-4000-8000-000000000005', 'e2e00000-0000-4000-8000-000000000006',
                    'e2e00000-0000-4000-8000-000000000007', 'e2e00000-0000-4000-8000-000000000008',
                    'e2e00000-0000-4000-8000-000000000009']::uuid[]) id;
select set_config('request.jwt.claim.sub', 'e2e00000-0000-4000-8000-000000000005', false), accept_community_rules();
select set_config('request.jwt.claim.sub', '', false);   -- nothing after this runs as a player
SQL
ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
SERVICE=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
export NEXT_PUBLIC_SUPABASE_URL=$API_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SUPABASE_SERVICE_ROLE_KEY=$SERVICE \
       SITE_URL=http://127.0.0.1:$PORT NEXT_TELEMETRY_DISABLED=1
echo "building the website against the local API ($API_URL)"
npx next build >/tmp/courtbook-api/web-build.log 2>&1 || { tail -40 /tmp/courtbook-api/web-build.log; exit 2; }
# a server left on the port would answer with an older build: refuse instead
curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/" && { echo "port $PORT is already in use: stop that server first"; exit 2; }
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT" >/tmp/courtbook-api/web.log 2>&1 &
WEBPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
export WEB_URL=http://127.0.0.1:$PORT
fail=0
# the closed-account gate (0175): only once the stage has it (start.sh then registers it in the local API's database)
PENDING_JOURNEY=; [ "$($PSQL -At -d "$API_DB" -c "select to_regprocedure('private.request_gate()') is not null")" = t ] && PENDING_JOURNEY=account_pending
for j in ${JOURNEYS:-staff_calendar walkin_ids player_booking courts_list games read_rules admin_layout price_acceptance route_access club_nav a11y_responsive club_onboarding coaching coach_contact weak_network club_apply club_report $PENDING_JOURNEY}; do
  echo "== $j"
  node "supabase/tests/web_e2e/$j.mjs" || fail=1
done
# E2E_HOOK (local qualification only, never set in CI): a script run here, with the website and API up, e.g.
# supabase/tests/web_e2e/price_qualify.sh (WS3, 13 Dec)
if [ -n "${E2E_HOOK:-}" ]; then . "$E2E_HOOK" || fail=1; fi
[ $fail = 0 ] || { echo "BROWSER JOURNEYS: FAIL"; exit 1; }
control() {   # journey, function to take away, step that must fail (a fresh new player for the player journey)
  $PSQL -q -d "$API_DB" -At -c "select 'revoke execute on function ' || oid::regprocedure || ' from authenticated, public;' from pg_proc where proname = '$2'" \
    | $PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 >/dev/null || { echo "control setup failed"; exit 2; }
  echo "== CONTROL $1: $2 revoked from signed-in users in the scratch database; the journey must fail at $3"
  out=$(E2E_WALKIN_DAY=8 E2E_NEW_PLAYER=e2e00000-0000-4000-8000-000000000004 E2E_JOINER=e2e00000-0000-4000-8000-000000000008 node "supabase/tests/web_e2e/$1.mjs" 2>&1); crc=$?
  echo "$out" | grep -E "^(FAIL|summary)" | head -6
  if [ $crc != 0 ] && echo "$out" | grep -q "^FAIL $3 "; then echo "CONTROL $1: caught"
  else echo "CONTROL $1 NOT CAUGHT: the journey did not fail at $3 without $2"; exit 1; fi
}
control_sql() {   # journey, SQL that opens a hole in the scratch database, pattern of the FAIL line that must appear
  $PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 -c "$2" >/dev/null || { echo "control setup failed"; exit 2; }
  $PSQL -q -d "$API_DB" -c "notify pgrst, 'reload schema'" >/dev/null; sleep 1
  echo "== CONTROL $1: $2"
  out=$(ROUTE_DAY=9 node "supabase/tests/web_e2e/$1.mjs" 2>&1); crc=$?
  echo "$out" | grep -E "^(FAIL|summary)" | head -4
  if [ $crc != 0 ] && echo "$out" | grep -qE "^FAIL $3"; then echo "CONTROL $1: caught"
  else echo "CONTROL $1 NOT CAUGHT (exit $crc); the journey's last lines:"; echo "$out" | tail -15 | sed 's/^/     /'; exit 1; fi
}
if [ "${WITH_CONTROL:-}" = 1 ]; then
  # a privilege change: another player becomes an admin (as a broken profile update would allow): the matrix must see it
  # (an RLS hole on bookings alone is NOT visible there: the booking page also filters on the signed-in player, by design)
  control_sql route_access "update profiles set roles = '{player,admin}' where id = 'e2e00000-0000-4000-8000-000000000005'" "/admin as other"
  control staff_calendar staff_book_req S2a   # 0128: the desk books through staff_book_req (staff_book only before 0128)
  control walkin_ids desk_request_outcome J2b   # Check must ask the database, never guess
  control player_booking reserve_quoted P4a     # 0130: the website books through reserve_quoted (book_at_desk inside it)
  control games join_match G2
  # W-1 (#460): the old layout (button at the very bottom, under the tab bar) forced with a style: C2 must fail
  echo "== CONTROL coach_contact: the button placed at the very bottom again; the journey must fail at C2"
  out=$(COACH_CONTROL=1 node supabase/tests/web_e2e/coach_contact.mjs 2>&1); crc=$?
  echo "$out" | grep -E "^FAIL" | head -3
  if [ $crc != 0 ] && echo "$out" | grep -q "^FAIL C2 "; then echo "CONTROL coach_contact: caught"; else echo "CONTROL coach_contact NOT CAUGHT"; exit 1; fi
  control read_rules mark_notices_read_v R2
  control club_apply admin_decide_club_application K5   # 0150: approving goes through the database function only
  control club_report admin_report_clubs CR2   # 0152: the admin link comes from the report's club id, never its text
  # 0130: the server's price check, not the page, is what refuses the unseen price: without it the journey must fail
  $PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 -c "create or replace function quote_money_equal(a jsonb, b jsonb) returns boolean language sql immutable as \$\$ select true \$\$" >/dev/null \
    || { echo "control setup failed"; exit 2; }
  $PSQL -q -d "$API_DB" -c "grant execute on function reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb) to authenticated" >/dev/null
  echo "== CONTROL price_acceptance: the recorded price is not compared with the accepted quote; the journey must fail at Q2a"
  out=$(node supabase/tests/web_e2e/price_acceptance.mjs 2>&1); crc=$?
  echo "$out" | grep -E "^(FAIL|summary)" | head -6
  if [ $crc != 0 ] && echo "$out" | grep -q "^FAIL Q2a "; then echo "CONTROL price_acceptance: caught"
  else echo "CONTROL price_acceptance NOT CAUGHT"; exit 1; fi
fi
echo "BROWSER JOURNEYS: PASS"
