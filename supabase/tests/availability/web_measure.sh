#!/usr/bin/env bash
# WS2: what the website's Courts list really costs at 10, 50, 100 and 500 clubs, old path against new, in Chrome against
# the real website build and the local database API. LOCAL ONLY (the same scratch API as web_e2e/run.sh).
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules bash supabase/tests/availability/web_measure.sh
# Old path = the same build on a database without club_day_summary (the website falls back to club_day_slots).
# Writes supabase/tests/availability/web-results.md.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; PORT=${WEB_PORT:-3101}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome}
[ -d "$PW_MODULE/playwright-core" ] || { echo "playwright-core not found in $PW_MODULE"; exit 2; }
mkdir -p /tmp/courtbook-api
bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
WEBPID=
cleanup() { [ -n "$WEBPID" ] && { pkill -P "$WEBPID" 2>/dev/null; kill "$WEBPID" 2>/dev/null; }; bash supabase/tests/api/stop.sh >/dev/null 2>&1; }
trap cleanup EXIT
. /tmp/courtbook-api/env
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac
reload() { $PSQL -q -d "$API_DB" -c "notify pgrst, 'reload schema'" >/dev/null; sleep 2; }
$PSQL -q -d "$API_DB" -X -v ON_ERROR_STOP=1 -c "set client_min_messages to warning" -f supabase/migrations/0129_availability_api.sql >/dev/null || exit 2
$PSQL -q -d "$API_DB" -X -c "update clubs set active = false where slug not like 'synth-%'" >/dev/null   # only the synthetic clubs are counted
$PSQL -q -d "$API_DB" -X -c "create table zz_summary_def as select pg_get_functiondef('club_day_summary(date,sport,text,text,text,int,int,uuid)'::regprocedure) d" >/dev/null
reload
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
export NEXT_PUBLIC_SUPABASE_URL=$API_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SITE_URL=http://127.0.0.1:$PORT NEXT_TELEMETRY_DISABLED=1 API_ANON=$ANON
npx next build >/tmp/courtbook-api/web-build.log 2>&1 || { tail -40 /tmp/courtbook-api/web-build.log; exit 2; }
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT" >/tmp/courtbook-api/web.log 2>&1 &
WEBPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
export WEB_URL=http://127.0.0.1:$PORT
out=supabase/tests/availability/web-results.md
{ echo "# Courts list on the website: requests and bytes (local, $(date -u +%Y-%m-%d))"; echo
  echo "Chrome against \`next start\` and the local database API (PostgREST). Synthetic clubs (supabase/tests/availability/synthetic.sql), the day after today, no filter."
  echo "**Server** = the database answers the website's server reads for the page (measured with the same calls). **Browser** = what Chrome downloads: the page itself (HTML with the data it carries), and every request to the database API after it."
  echo; echo "| Clubs | Path | Server: answer bytes | Page HTML bytes | Browser: API requests / bytes to list every club | Tap a time: requests / bytes |"
  echo "|---|---|---|---|---|---|"; } > $out
have=0
for n in ${SIZES:-10 50 100 500}; do
  $PSQL -q -d "$API_DB" -X -v ON_ERROR_STOP=1 -v clubs=$((n - have)) -v first=$((have + 1)) -f supabase/tests/availability/synthetic.sql >/dev/null || exit 2; have=$n
  for path in new old; do
    if [ $path = old ]; then $PSQL -q -d "$API_DB" -X -c "drop function club_day_summary(date,sport,text,text,text,int,int,uuid)" >/dev/null
    else $PSQL -q -d "$API_DB" -X -At -c "select d from zz_summary_def" | $PSQL -q -d "$API_DB" -X >/dev/null
         $PSQL -q -d "$API_DB" -X -c "grant execute on function club_day_summary(date,sport,text,text,text,int,int,uuid) to anon, authenticated" >/dev/null; fi
    reload
    CLUBS=$n PATHNAME=$path node supabase/tests/availability/web_measure.mjs >> $out || exit 1
  done
done
cat $out
