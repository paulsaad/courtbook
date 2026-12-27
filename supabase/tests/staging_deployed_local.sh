#!/usr/bin/env bash
# Local rehearsal of the deployed-site acceptance (staging_deployed_accept.mjs, MODE=local). LOCAL ONLY.
# This commit's website is built against a scratch copy of courtbook_test behind PostgREST (supabase/tests/api), served
# on 127.0.0.1:3100, behind a stand-in for Vercel's login wall on 127.0.0.1:3101 that answers 401 unless the request
# carries the automation bypass header. Controls first: a missing bypass, a wrong expected commit and a build Vercel
# skipped must each stop the run in its read-only preflight, with 0 writes and the database's checksum unchanged. Then
# the acceptance runs, with another run's look-alike fixtures present (account, level, match, court, club): they must
# survive this run's cleanup, and the database checksum must be identical before and after the full run.
# KNOWN_GAPS=phone_in_use (the first release, 4cbef13's website): the gap is first run NOT declared (C4) and must fail at
# P3e alone, still removing everything it made; then the acceptance runs with it declared.
# Identity answers come from a fixture standing in for GitHub's API (on staging they are GitHub's and Vercel's).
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
# D1c probes the deletion worker route unsigned: it must answer 401, which needs a configured secret (random, local only)
CRON_SECRET=local-cron-$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n') node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3100 >/tmp/courtbook-api/web.log 2>&1 &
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
# GitHub's answers for the identity checks (D0a, D0b), standing in for the API: staging-web at GOOD, Vercel built it
GOOD=$(printf 'a%.0s' $(seq 1 40)); OTHER=$(printf 'b%.0s' $(seq 1 40))
fixture() {   # head sha, Vercel status description → a GitHub fixture file
  printf '{"branches/staging-web": {"commit": {"sha": "%s"}}, "commits/%s/statuses?per_page=100": [{"context": "Vercel – courtbook-staging", "state": "success", "description": "%s"}]}' "$1" "$GOOD" "$2" > "/tmp/courtbook-api/gh-$3.json"
}
fixture "$GOOD" "Deployment has completed" ok
fixture "$GOOD" "Canceled by Ignored Build Step" skipped
# a checksum of everything the journey could write (accounts, profiles, clubs, courts, staff, bookings, blocks, payments,
# notifications): a preflight that stops must leave it exactly as it was
snap() { $PSQL -X -At -d "$API_DB" -c "select md5(concat_ws('|',
  (select string_agg(id::text || email, ',' order by id) from auth.users),
  (select string_agg(id::text || coalesce(name, '') || coalesce(phone, '') || coalesce(age_confirmed_at::text, ''), ',' order by id) from profiles),
  (select string_agg(id::text || slug || active::text || coalesce(payment_mode::text, ''), ',' order by id) from clubs),
  (select string_agg(id::text || name || active::text, ',' order by id) from courts),
  (select string_agg(club_id::text || profile_id::text, ',' order by club_id, profile_id) from club_staff),
  (select string_agg(id::text || status::text || start_at::text, ',' order by id) from bookings),
  (select string_agg(id::text, ',' order by id) from blocks),
  (select string_agg(id::text || status::text, ',' order by id) from payments),
  (select string_agg(id::text, ',' order by id) from notifications),
  (select string_agg(id::text || status::text, ',' order by id) from matches),
  (select string_agg(match_id::text || profile_id::text || status::text, ',' order by match_id, profile_id) from match_players),
  (select string_agg(id::text, ',' order by id) from match_messages),
  (select string_agg(profile_id::text || sport::text || level, ',' order by profile_id, sport) from player_levels)))"; }
control() {   # name, expected failing check, env assignments...
  local name=$1 want=$2; shift 2
  local before after out
  before=$(snap)
  out=$(env "$@" node supabase/tests/staging_deployed_accept.mjs 2>&1); local rc=$?
  after=$(snap)
  echo "$out" | grep -E "^  FAIL|PREFLIGHT"
  if [ $rc != 0 ] && echo "$out" | grep -q "FAIL  $want " && echo "$out" | grep -q "writes to the staging database: 0" && [ "$before" = "$after" ]; then
    echo "CONTROL $name: caught — stopped in the preflight, 0 writes, database checksum unchanged"
  else echo "$out" | tail -15; echo "CONTROL $name NOT CAUGHT (rc $rc, checksum $([ "$before" = "$after" ] && echo same || echo CHANGED))"; exit 1; fi
}
echo "== C1 missing bypass"
control "missing bypass" D1 BYPASS= EXPECTED_SHA=$GOOD GH_FIXTURE=/tmp/courtbook-api/gh-ok.json
echo "== C2 wrong expected commit"
control "wrong expected SHA" D0a BYPASS=$BYPASS EXPECTED_SHA=$OTHER GH_FIXTURE=/tmp/courtbook-api/gh-ok.json
echo "== C3 Vercel skipped the build"
control "skipped build" D0b BYPASS=$BYPASS EXPECTED_SHA=$GOOD GH_FIXTURE=/tmp/courtbook-api/gh-skipped.json
echo "== isolation: another run's look-alike fixtures must survive this run's cleanup"
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "decoys failed"; exit 2; }
insert into auth.users (id, email) values ('dec00000-0000-4000-8000-000000000001', 'dep-desk-otherrun0@courtbook.test');
insert into courts (club_id, name, sport, surface, sort) select id, 'zz-dep-otherrun0', 'padel', 'test', 942 from clubs where slug = 'batroun';
insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes)
  values ('zz dep other run', 'zz-dep-otherrun0', 30, 6, '08:00', '23:00', 60, 120);
insert into player_levels (profile_id, sport, level) values ('dec00000-0000-4000-8000-000000000001', 'padel', 5);
insert into matches (club_id, sport, organizer_id, start_at, players_needed, note)
  select id, 'padel', 'dec00000-0000-4000-8000-000000000001', now() + interval '9 days', 3, 'zz dep otherrun0' from clubs where slug = 'batroun';
SQL
if echo "${KNOWN_GAPS-}" | grep -q phone_in_use; then
  echo "== C4 the same gap NOT declared: the run must fail at P3e only, and still remove everything it made"
  before=$(snap)
  out=$(KNOWN_GAPS= BYPASS=$BYPASS EXPECTED_SHA=$GOOD GH_FIXTURE=/tmp/courtbook-api/gh-ok.json node supabase/tests/staging_deployed_accept.mjs 2>&1); rc=$?; echo "$out" > /tmp/courtbook-api/c4.log
  after=$(snap)
  fl=$(echo "$out" | grep -E "^  FAIL" | awk '{print $2}' | tr '\n' ' ')
  echo "$out" | grep -E "^  FAIL|^  KNOWN|Z1"
  [ $rc != 0 ] && [ "$fl" = "P3e " ] && [ "$before" = "$after" ] && echo "CONTROL undeclared gap: caught — P3e alone failed; database checksum unchanged after cleanup" \
    || { echo "CONTROL undeclared gap NOT as expected (rc $rc, failed: $fl, checksum $([ "$before" = "$after" ] && echo same || echo CHANGED))"; exit 1; }
fi
echo "== the acceptance (identity from the fixture, the bypass; known gaps: ${KNOWN_GAPS:-none})"
before=$(snap)
BYPASS=$BYPASS EXPECTED_SHA=$GOOD GH_FIXTURE=/tmp/courtbook-api/gh-ok.json KNOWN_GAPS="${KNOWN_GAPS-}" node supabase/tests/staging_deployed_accept.mjs || exit 1
[ "$before" = "$(snap)" ] && echo "CLEANUP: database checksum identical before and after the full run" || { echo "CLEANUP: checksum CHANGED"; exit 1; }
left=$($PSQL -X -At -d "$API_DB" -c "select (select count(*) from auth.users where email = 'dep-desk-otherrun0@courtbook.test') + (select count(*) from courts where name = 'zz-dep-otherrun0') + (select count(*) from clubs where slug = 'zz-dep-otherrun0') + (select count(*) from player_levels where profile_id = 'dec00000-0000-4000-8000-000000000001') + (select count(*) from matches where note = 'zz dep otherrun0')")
[ "$left" = 5 ] && echo "ISOLATION: another run's account, level, match, court and club are untouched (5/5)" || { echo "ISOLATION FAILED: $left/5 left"; exit 1; }
# Review of #434 (11 Dec): the end checks catch a planted defect. stray: a court with this run's name in an existing club
# (a row the names reach that the run did not make) → Z0 fails and the clean-up is withheld (nothing is deleted by name);
# touch: an existing club changed during the run → U1 fails. The rehearsal then repairs the scratch database itself.
for plant in stray:Z0 touch:U1; do
  name=${plant%%:*}; want=${plant#*:}; before=$(snap)
  out=$(DEP_PLANT=$name BYPASS=$BYPASS EXPECTED_SHA=$GOOD GH_FIXTURE=/tmp/courtbook-api/gh-ok.json KNOWN_GAPS="${KNOWN_GAPS-}" node supabase/tests/staging_deployed_accept.mjs 2>&1); rc=$?
  st=$(echo "$out" | sed -nE 's/^--- fixtures: dep-\*-([a-z0-9]+)@.*/\1/p' | head -1)
  fl=$(echo "$out" | grep -E "^  FAIL" | awk '{print $2}' | tr '\n' ' ')
  if [ "$name" = stray ]; then
    kept=$($PSQL -X -At -d "$API_DB" -c "select count(*) from courts where name = 'zz-dep-$st'")
    $PSQL -X -q -d "$API_DB" -c "begin; delete from match_messages where profile_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test') or match_id in (select id from matches where note = 'zz dep $st');
      delete from match_players where profile_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test') or match_id in (select id from matches where note = 'zz dep $st');
      delete from notifications where profile_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test') or actor_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test');
      delete from matches where note = 'zz dep $st'; delete from player_levels where profile_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test');
      delete from payments where booking_id in (select id from bookings where court_id in (select id from courts where name = 'zz-dep-$st') or player_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test') or created_by in (select id from auth.users where email like 'dep-%-$st@courtbook.test'));
      delete from bookings where court_id in (select id from courts where name = 'zz-dep-$st') or player_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test') or created_by in (select id from auth.users where email like 'dep-%-$st@courtbook.test');
      delete from blocks where court_id in (select id from courts where name = 'zz-dep-$st'); delete from price_rules where club_id in (select id from clubs where slug like 'zz-dep%-$st');
      delete from club_staff where club_id in (select id from clubs where slug like 'zz-dep%-$st') or profile_id in (select id from auth.users where email like 'dep-%-$st@courtbook.test');
      delete from courts where name = 'zz-dep-$st'; delete from clubs where slug like 'zz-dep%-$st'; delete from auth.users where email like 'dep-%-$st@courtbook.test'; commit;" >/dev/null
    [ $rc != 0 ] && echo " $fl" | grep -q " Z0 " && [ "$kept" -ge 2 ] && [ "$before" = "$(snap)" ] \
      && echo "CONTROL stray: caught — Z0 failed, the clean-up was withheld (the run's court and the stray one both kept: $kept), repaired by the rehearsal" \
      || { echo "$out" | grep -E "^  FAIL"; echo "CONTROL stray NOT caught (rc $rc, failed: $fl, kept $kept)"; exit 1; }
  else
    $PSQL -X -q -d "$API_DB" -c "update clubs set name = replace(name, ' (touched)', '') where slug = 'batroun'" >/dev/null
    [ $rc != 0 ] && [ "$fl" = "U1 " ] && [ "$before" = "$(snap)" ] && echo "CONTROL touch: caught — U1 alone failed; everything else cleaned up" \
      || { echo "$out" | grep -E "^  FAIL"; echo "CONTROL touch NOT caught (rc $rc, failed: $fl)"; exit 1; }
  fi
done
echo "DEPLOYED ACCEPTANCE (local rehearsal): PASS"
