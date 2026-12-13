#!/usr/bin/env bash
# WS4 (13 Dec): the route-by-role matrix (route_matrix.mjs) over HTTP; the same set-up as portal.sh: builds club090 (build.sh), serves it through the local API (PostgREST,
# supabase/tests/api/start.sh, which takes courtbook_test: a copy of club090 is put there), builds and starts the website
# against it, runs portal.mjs (journeys + screenshots). LOCAL ONLY: nothing can reach staging or live.
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules bash supabase/tests/club090/portal.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; PORT=${WEB_PORT:-3100}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome}
[ "${SKIP_BUILD_DB:-}" = 1 ] || bash supabase/tests/club090/build.sh club090 || exit 2
$PSQL -X -q -d postgres -c "drop database if exists courtbook_test" -c "create database courtbook_test template club090" >/dev/null 2>&1 || exit 2
mkdir -p /tmp/courtbook-api
bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
WEBPID=
cleanup() { [ -n "$WEBPID" ] && { pkill -P "$WEBPID" 2>/dev/null; kill "$WEBPID" 2>/dev/null; }; bash supabase/tests/api/stop.sh >/dev/null 2>&1; rm -rf public/test-media; }
trap cleanup EXIT
# synthetic photos for Cedars' public page, served by the website for this run only (removed on exit, never committed)
python3 -I supabase/tests/club090/test_photos.py public/test-media >/dev/null || exit 2
. /tmp/courtbook-api/env
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac
ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
# the media route writes as the service role (local API's own key, signed with this run's secret; never a real key)
export SUPABASE_SERVICE_ROLE_KEY=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
export NEXT_PUBLIC_SUPABASE_URL=$API_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SITE_URL=http://127.0.0.1:$PORT NEXT_TELEMETRY_DISABLED=1
if [ "${SKIP_BUILD_WEB:-}" != 1 ]; then npx next build >/tmp/club090-build.log 2>&1 || { tail -30 /tmp/club090-build.log; exit 2; }; fi
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p $PORT >/tmp/club090-web.log 2>&1 & WEBPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
WEB_URL=http://127.0.0.1:$PORT API_DB=$API_DB node supabase/tests/club090/route_matrix.mjs
