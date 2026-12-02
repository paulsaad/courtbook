#!/usr/bin/env bash
# Local rehearsal of the deployed-site acceptance (staging_deployed_accept.mjs, MODE=local). LOCAL ONLY.
# This commit's website is built against a scratch copy of courtbook_test behind PostgREST (supabase/tests/api), served
# on 127.0.0.1:3100, behind a stand-in for Vercel's login wall on 127.0.0.1:3101 that answers 401 unless the request
# carries the automation bypass header. The acceptance runs against 3101 with the bypass; then, as a control, without it
# (it must fail at D1 and D0c). Identity (D0a, D0b) is GitHub's and Vercel's, checked only on staging.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules bash supabase/tests/staging_deployed_local.sh
set -u
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome}
$PSQL -At -d courtbook_test -c "select 1" >/dev/null 2>&1 || { echo "courtbook_test missing: run supabase/tests/run.sh first"; exit 2; }
mkdir -p /tmp/courtbook-api
bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
WEBPID=; WALLPID=
cleanup() { for p in $WEBPID $WALLPID; do pkill -P "$p" 2>/dev/null; kill "$p" 2>/dev/null; done; bash supabase/tests/api/stop.sh >/dev/null 2>&1; }
trap cleanup EXIT
. /tmp/courtbook-api/env
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac
ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
SERVICE=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
export NEXT_PUBLIC_SUPABASE_URL=$API_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SUPABASE_SERVICE_ROLE_KEY=$SERVICE SITE_URL=http://127.0.0.1:3101 NEXT_TELEMETRY_DISABLED=1
echo "building the website against the local API"
npx next build >/tmp/courtbook-api/web-build.log 2>&1 || { tail -30 /tmp/courtbook-api/web-build.log; exit 2; }
for p in 3100 3101; do curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$p/" && { echo "port $p in use"; exit 2; }; done
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3100 >/tmp/courtbook-api/web.log 2>&1 &
WEBPID=$!
BYPASS=local-bypass-$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')
# the login wall: 401 unless the bypass header is present (as Vercel's protection answers an unauthenticated request)
BYPASS=$BYPASS node -e '
const http = require("node:http");
http.createServer((req, res) => {
  if (req.headers["x-vercel-protection-bypass"] !== process.env.BYPASS) { res.writeHead(401, { "content-type": "text/plain" }); res.end("Authentication Required"); return; }
  const h = { ...req.headers }; delete h["x-vercel-protection-bypass"];
  const up = http.request({ host: "127.0.0.1", port: 3100, path: req.url, method: req.method, headers: h }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on("error", () => { res.writeHead(502); res.end(); }); req.pipe(up);
}).listen(3101, "127.0.0.1");' >/tmp/courtbook-api/wall.log 2>&1 &
WALLPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:3100/" && break; sleep 0.5; done
export MODE=local WEB_URL=http://127.0.0.1:3101 API_DB SHOTS=/tmp/courtbook-api/deployed
echo "== with the bypass"
BYPASS=$BYPASS node supabase/tests/staging_deployed_accept.mjs || exit 1
echo "== CONTROL: without the bypass (the wall must stop it at D0c and D1)"
out=$(BYPASS= node supabase/tests/staging_deployed_accept.mjs 2>&1)
echo "$out" | grep -E "^  FAIL|summary"
echo "$out" | grep -q "FAIL  D0c" && echo "$out" | grep -q "FAIL  D1 " && echo "CONTROL: caught" || { echo "CONTROL NOT CAUGHT"; exit 1; }
echo "DEPLOYED ACCEPTANCE (local rehearsal): PASS"
