#!/usr/bin/env bash
# Home role selector + For coaches PREVIEW (19 Dec, Paul): actual renders of the real build at desktop and phone sizes,
# signed out and signed in (with an approved photo, so the top bar's account picture shows). The same local setup as preview.sh:
# the real website build (`next build` + `next start` on 127.0.0.1) against the real database API on a scratch copy.
# LOCAL ONLY: nothing can reach staging or live; the build gets the local API's URL and keys only. Screening is NOT
# configured locally, so a real Save ends in the route's "We couldn't check this photo" (503) after the real claim,
# decode and re-encode; the published and rejected states answer from a stub in the browser, labelled as such.
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh                       # courtbook_test, once
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules MODE=after WEB_DIR=. bash supabase/tests/web_e2e/photo_flow.sh
#   MODE=before WEB_DIR=<a worktree of the commit before>                       # the same, for the old flow
set -u
cd "$(dirname "$0")/../../.."
HERE=$PWD
PSQL=${PSQL:-psql}
PORT=${WEB_PORT:-3100}
MODE=${MODE:-after}; WEB_DIR=${WEB_DIR:-.}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome} OUT=${OUT:-/tmp/home-roles} MODE
[ -d "$PW_MODULE/playwright-core" ] || { echo "playwright-core not found in $PW_MODULE"; exit 2; }
$PSQL -At -d courtbook_test -c "select 1" >/dev/null 2>&1 || { echo "courtbook_test missing: run supabase/tests/run.sh first"; exit 2; }
mkdir -p /tmp/courtbook-api "$OUT"
bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
WEBPID=
cleanup() { [ -n "$WEBPID" ] && { pkill -P "$WEBPID" 2>/dev/null; kill "$WEBPID" 2>/dev/null; }; bash "$HERE/supabase/tests/api/stop.sh" >/dev/null 2>&1; }
trap cleanup EXIT
. /tmp/courtbook-api/env
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac

node --input-type=module -e '
import sharp from "sharp";
const cur = await sharp({ create: { width: 256, height: 256, channels: 3, background: "#2f6f5a" } }).composite([{ input: Buffer.from("<svg width=\"256\" height=\"256\"><circle cx=\"128\" cy=\"100\" r=\"46\" fill=\"#e3f3ea\"/><rect x=\"58\" y=\"160\" width=\"140\" height=\"96\" rx=\"48\" fill=\"#e3f3ea\"/></svg>"), top: 0, left: 0 }]).webp({ quality: 80 }).toBuffer();
process.stdout.write(cur.toString("hex"));' > /tmp/courtbook-api/current.hex || { echo "test photo failed"; exit 2; }
P=e2e00000-0000-4000-8000-000000000002
PA=e2e00000-0000-4000-8000-000000000009
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "fixtures failed"; exit 2; }
insert into auth.users (id, email) values ('$P', 'player@e2e.test');
update profiles set name = 'Paul Tester', phone = '+96170000002' where id = '$P';
select set_config('request.jwt.claim.sub', '$P', false), confirm_age(true, 'web');
select set_config('request.jwt.claim.sub', '', false);
insert into app_settings (key, value) values ('photo_uploads_paused', 'off') on conflict (key) do update set value = 'off';
update profiles set photo_rules_accepted_at = now() where id = '$P';
select publish_player_photo('$P', claim_photo_screening('$P'), decode('$(cat /tmp/courtbook-api/current.hex)', 'hex'), 256, 256);
-- WS3 (19 Dec): an upcoming booking for the player (two days ahead, at the desk), and an Arabic-named player without a
-- photo; Batroun's name gets Arabic as well (scratch copy only)
insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, price_usd, fee_usd, created_by)
select c.id, k.id, '$P', 'confirmed', 'staff',
       (((now() at time zone 'Asia/Beirut')::date + 2) + time '19:00') at time zone 'Asia/Beirut',
       (((now() at time zone 'Asia/Beirut')::date + 2) + time '20:00') at time zone 'Asia/Beirut', 30, 0, '$P'
from clubs c join courts k on k.club_id = c.id where c.slug = 'batroun' order by k.name limit 1;
insert into auth.users (id, email) values ('$PA', 'arabic@e2e.test');
update profiles set name = 'رنا حداد', phone = '+96170000009' where id = '$PA';
select set_config('request.jwt.claim.sub', '$PA', false), confirm_age(true, 'web');
select set_config('request.jwt.claim.sub', '', false);
update clubs set name = 'نادي البترون Batroun Padel' where slug = 'batroun';
SQL
ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
SERVICE=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
export NEXT_PUBLIC_SUPABASE_URL=$API_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SUPABASE_SERVICE_ROLE_KEY=$SERVICE \
       SITE_URL=http://127.0.0.1:$PORT NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_PHOTO_UPLOADS=on
echo "building ($WEB_DIR) against the local API ($API_URL)"
[ -n "${SKIP_BUILD:-}" ] || (cd "$WEB_DIR" && npx next build >/tmp/courtbook-api/web-build-roles.log 2>&1) || { tail -40 /tmp/courtbook-api/web-build-roles.log; exit 2; }
curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/" && { echo "port $PORT is already in use"; exit 2; }
(cd "$WEB_DIR" && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT") >/tmp/courtbook-api/web-roles.log 2>&1 &
WEBPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
export WEB_URL=http://localhost:$PORT PLAYER=$P ARABIC_PLAYER=$PA
node supabase/tests/web_e2e/home_roles.mjs
