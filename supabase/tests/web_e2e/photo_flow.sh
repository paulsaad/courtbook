#!/usr/bin/env bash
# Profile photo flow, BEFORE/AFTER screenshots and measurements (photo UX, 18 Dec). The same local setup as preview.sh:
# the real website build (`next build` + `next start` on 127.0.0.1) against the real database API on a scratch copy.
# LOCAL ONLY: nothing can reach staging or live; the build gets the local API's URL and keys only. Screening is NOT
# configured locally, so a real Save ends in the route's "We couldn't check this photo" (503) after the real claim,
# decode and re-encode; the published and rejected states answer from a stub in the browser, labelled as such.
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh                       # courtbook_test, once
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules MODE=after WEB_DIR=. bash supabase/tests/web_e2e/photo_flow.sh
#   MODE=before WEB_DIR=<a worktree of the commit before>                       # the same, for the old flow
#   SCRIPT=photo_formats.mjs                                                    # GIF, rotated, HEIC, remove (19 Dec)
set -u
cd "$(dirname "$0")/../../.."
HERE=$PWD
PSQL=${PSQL:-psql}
PORT=${WEB_PORT:-3100}
MODE=${MODE:-after}; WEB_DIR=${WEB_DIR:-.}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome} OUT=${OUT:-/tmp/photo-flow} MODE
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

# the test photos: a 4032×3024 camera-sized JPEG (photo-like detail), and a current approved photo for the player
node --input-type=module -e '
import sharp from "sharp";
const W = 4032, H = 3024, raw = Buffer.alloc(W * H * 3);
let s = 7; const r = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = (y * W + x) * 3, n = r() * 40;
  raw[i] = (40 + 140 * x / W + n) | 0; raw[i + 1] = (90 + 100 * Math.sin(y / 180) + n) | 0; raw[i + 2] = (120 + 80 * Math.cos((x + y) / 260) + n) | 0;
}
await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92 }).toFile(process.env.OUT + "/camera.jpg");
const cur = await sharp({ create: { width: 256, height: 256, channels: 3, background: "#2f6f5a" } }).webp({ quality: 80 }).toBuffer();
process.stdout.write(cur.toString("hex"));' > /tmp/courtbook-api/current.hex || { echo "test photos failed"; exit 2; }
P=e2e00000-0000-4000-8000-000000000002
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "fixtures failed"; exit 2; }
insert into auth.users (id, email) values ('$P', 'player@e2e.test');
update profiles set name = 'Rana Player', phone = '+96170000002' where id = '$P';
select set_config('request.jwt.claim.sub', '$P', false), confirm_age(true, 'web');
select set_config('request.jwt.claim.sub', '', false);
-- local scratch only: uploads open in this copy so the real route runs its claim; the player has a current photo
insert into app_settings (key, value) values ('photo_uploads_paused', 'off') on conflict (key) do update set value = 'off';
SQL
# a current approved photo, published the only way the route does (claim, then publish), with the rules agreed for it
# and the agreement then cleared again, so the flow under test starts as a first-time agreement
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "current photo fixture failed"; exit 2; }
update profiles set photo_rules_accepted_at = now() where id = '$P';
select publish_player_photo('$P', claim_photo_screening('$P'), decode('$(cat /tmp/courtbook-api/current.hex)', 'hex'), 256, 256);
update profiles set photo_rules_accepted_at = null where id = '$P';
delete from player_photo_uploads where profile_id = '$P';
SQL
ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
SERVICE=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
export NEXT_PUBLIC_SUPABASE_URL=$API_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SUPABASE_SERVICE_ROLE_KEY=$SERVICE \
       SITE_URL=http://127.0.0.1:$PORT NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_PHOTO_UPLOADS=on
echo "building $MODE ($WEB_DIR) against the local API ($API_URL)"
[ -n "${SKIP_BUILD:-}" ] || (cd "$WEB_DIR" && npx next build >/tmp/courtbook-api/web-build-$MODE.log 2>&1) || { tail -40 /tmp/courtbook-api/web-build-$MODE.log; exit 2; }
curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/" && { echo "port $PORT is already in use"; exit 2; }
(cd "$WEB_DIR" && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT") >/tmp/courtbook-api/web-$MODE.log 2>&1 &
WEBPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
export WEB_URL=http://localhost:$PORT PLAYER=$P PHOTO=$OUT/camera.jpg
# SCRIPT=photo_formats.mjs (19 Dec, WS2): GIF / rotated / HEIC through the real build, a real Remove; then the bytes the
# browser sent are checked on the server side (published and screened copies agree)
SCRIPT=${SCRIPT:-photo_flow.mjs}
node "supabase/tests/web_e2e/$SCRIPT" || exit 1
if [ "$SCRIPT" = photo_formats.mjs ]; then
  (cd "$HERE" && PHOTO_SENT=$OUT npx vitest run src/lib/playerPhoto/sentEquivalence.test.ts) || exit 1
fi
