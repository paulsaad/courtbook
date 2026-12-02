#!/usr/bin/env bash
# The staff calendar in a real browser (Chrome), against the real website build and the real database API.
# LOCAL ONLY: a scratch copy of courtbook_test behind PostgREST (supabase/tests/api/start.sh), a minimal local stand-in
# for Supabase Auth's user endpoint (in supabase/tests/api/proxy.mjs), and `next build` + `next start` on 127.0.0.1.
# Nothing here can reach staging or live: the website is built with the local API's URL and keys only.
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh                       # courtbook_test, once
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules bash supabase/tests/web_e2e/staff_calendar.sh
# Needs: npm ci (next, @supabase/ssr), playwright-core in PW_MODULE (outside the repository), Chrome (CHROME, default
# /usr/bin/google-chrome).
# WITH_CONTROL=1: after the journey passes, staff_book (the desk's walk-in booking function) is taken away from signed-in
# users in the scratch database and the journey runs again: it must then FAIL at its first desk booking (S2a), which
# shows that it really drives the calendar end to end rather than passing on its own.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
PORT=${WEB_PORT:-3100}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome}
[ -d "$PW_MODULE/playwright-core" ] || { echo "playwright-core not found in $PW_MODULE (npm install playwright-core there)"; exit 2; }
[ -x "$CHROME" ] || { echo "Chrome not found at $CHROME"; exit 2; }
$PSQL -At -d courtbook_test -c "select 1" >/dev/null 2>&1 || { echo "courtbook_test missing: run supabase/tests/run.sh first"; exit 2; }

bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
WEBPID=
cleanup() { [ -n "$WEBPID" ] && { pkill -P "$WEBPID" 2>/dev/null; kill "$WEBPID" 2>/dev/null; }; bash supabase/tests/api/stop.sh >/dev/null 2>&1; }
trap cleanup EXIT
. /tmp/courtbook-api/env
grep -q '^API_CHECK=200' /tmp/courtbook-api/start.log || { echo "local API did not answer"; cat /tmp/courtbook-api/start.log; exit 2; }
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac

# fixtures in the scratch API database: a staff member at the demo club, a player, and a second club (not theirs)
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 <<'SQL' >/dev/null || { echo "fixtures failed"; exit 2; }
insert into auth.users (id, email) values ('e2e00000-0000-4000-8000-000000000001', 'desk@e2e.test'),
                                         ('e2e00000-0000-4000-8000-000000000002', 'player@e2e.test');
update profiles set name = 'Desk Tester' where id = 'e2e00000-0000-4000-8000-000000000001';
update profiles set name = 'Rana Player', phone = '+96170000002' where id = 'e2e00000-0000-4000-8000-000000000002';
insert into club_staff (club_id, profile_id) select id, 'e2e00000-0000-4000-8000-000000000001' from clubs where slug = 'batroun';
insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes)
  values ('Other Club', 'other-club-e2e', 30, 6, '08:00', '23:00', 60, 120);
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
WEB_URL=http://127.0.0.1:$PORT node "${E2E_SCRIPT:-supabase/tests/web_e2e/staff_calendar.mjs}"; rc=$?
[ $rc = 0 ] || exit 1
if [ "${WITH_CONTROL:-}" = 1 ]; then
  $PSQL -q -d "$API_DB" -At -c "select 'revoke execute on function ' || oid::regprocedure || ' from authenticated, public;' from pg_proc where proname = 'staff_book'" \
    | $PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 >/dev/null || { echo "control setup failed"; exit 2; }
  echo "== CONTROL: staff_book revoked from signed-in users in the scratch database; the journey must fail at S2a"
  out=$(WEB_URL=http://127.0.0.1:$PORT node supabase/tests/web_e2e/staff_calendar.mjs 2>&1); crc=$?
  echo "$out" | grep -E "^(FAIL|summary)" | head -6
  if [ $crc != 0 ] && echo "$out" | grep -q "^FAIL S2a"; then echo "CONTROL: caught (the journey failed at the desk booking, as it must)"
  else echo "CONTROL NOT CAUGHT: the journey did not fail at S2a without staff_book"; exit 1; fi
fi
echo "STAFF CALENDAR (browser): PASS"
