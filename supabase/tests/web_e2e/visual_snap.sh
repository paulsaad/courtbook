#!/usr/bin/env bash
# Website visual design v1 renders and clickable static snapshot (LOCAL ONLY): the same setup and fixtures as preview.sh,
# then visual_snap.mjs. Output in SNAP_DIR (default /tmp/matchslot-visual).
# Website PREVIEW screenshots for visual acceptance (#190): the same local setup as run.sh (the real website build and
# the real database API on a scratch copy), plus a booking, an open game and an admin, then preview.mjs. ACTUAL renders.
# LOCAL ONLY: a scratch copy of courtbook_test behind PostgREST (supabase/tests/api/start.sh), a minimal local stand-in
# for Supabase Auth's user endpoint (in supabase/tests/api/proxy.mjs), and `next build` + `next start` on 127.0.0.1.
# Nothing here can reach staging or live: the website is built with the local API's URL and keys only.
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh                       # courtbook_test, once
#   PSQL="sudo -u postgres psql" PW_MODULE=/tmp/pwdeps/node_modules PREVIEW_DIR=/tmp/matchslot-preview bash supabase/tests/web_e2e/preview.sh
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
                                         ('e2e00000-0000-4000-8000-000000000008', 'joiner2@e2e.test');   -- the games control's joiner
update clubs set payment_mode = 'at_desk' where slug = 'batroun';
update profiles set name = 'Desk Tester' where id = 'e2e00000-0000-4000-8000-000000000001';
update profiles set name = 'Rana Player', phone = '+96170000002' where id = 'e2e00000-0000-4000-8000-000000000002';
insert into club_staff (club_id, profile_id) select id, 'e2e00000-0000-4000-8000-000000000001' from clubs where slug = 'batroun';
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
                    'e2e00000-0000-4000-8000-000000000007', 'e2e00000-0000-4000-8000-000000000008']::uuid[]) id;
select set_config('request.jwt.claim.sub', 'e2e00000-0000-4000-8000-000000000005', false), accept_community_rules();
select set_config('request.jwt.claim.sub', '', false);   -- nothing after this runs as a player
SQL
ANON=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
SERVICE=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
export NEXT_PUBLIC_SUPABASE_URL=$API_URL NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SUPABASE_SERVICE_ROLE_KEY=$SERVICE \
       SITE_URL=http://127.0.0.1:$PORT NEXT_TELEMETRY_DISABLED=1
echo "building the website against the local API ($API_URL)"
[ -n "${SKIP_BUILD:-}" ] && [ -d .next ] || { npx next build >/tmp/courtbook-api/web-build.log 2>&1 || { tail -40 /tmp/courtbook-api/web-build.log; exit 2; }; }
# a server left on the port would answer with an older build: refuse instead
curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/" && { echo "port $PORT is already in use: stop that server first"; exit 2; }
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT" >/tmp/courtbook-api/web.log 2>&1 &
WEBPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
export WEB_URL=http://127.0.0.1:$PORT
# preview fixtures: Omar (a player with age, level and rules) books Padel 1 two days ahead and posts an open game; Olga is an admin
DAY=$($PSQL -At -d "$API_DB" -c "select to_char((now() at time zone 'Asia/Beirut')::date + 2, 'YYYY-MM-DD')")
BOOKING=$($PSQL -At -d "$API_DB" -v ON_ERROR_STOP=1 -c "select set_config('request.jwt.claim.sub', 'e2e00000-0000-4000-8000-000000000005', false)" \
  -c "select (t_book_at_desk(c.id, ((date '$DAY' + time '18:00') at time zone 'Asia/Beirut'), ((date '$DAY' + time '19:30') at time zone 'Asia/Beirut'), gen_random_uuid()))::text from courts c join clubs k on k.id = c.club_id where k.slug = 'batroun' and c.name = 'Padel 1'" | tail -1)
BOOKING_ID=$($PSQL -At -d "$API_DB" -c "select id from bookings where player_id = 'e2e00000-0000-4000-8000-000000000005' order by created_at desc limit 1")
MATCH_ID=$($PSQL -At -d "$API_DB" -v ON_ERROR_STOP=1 -c "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode, level_min, level_max, note)
  select id, 'padel', 'e2e00000-0000-4000-8000-000000000005', ((date '$DAY' + time '20:00') at time zone 'Asia/Beirut'), ((date '$DAY' + time '21:30') at time zone 'Asia/Beirut'), 3, 'open', 'open', 3, 5, 'Friendly doubles, all welcome'
  from clubs where slug = 'batroun' returning id" | head -1)
$PSQL -q -d "$API_DB" -c "update profiles set roles = '{player,admin}', name = 'Olga Admin' where id = 'e2e00000-0000-4000-8000-000000000007'" >/dev/null
# Olga is also the photo moderator (0101), so the admin home shows the backlog line and /admin/photos the queue (0111)
$PSQL -q -d "$API_DB" -c "do \$\$ begin if to_regclass('public.photo_moderators') is not null then insert into photo_moderators (profile_id, note) values ('e2e00000-0000-4000-8000-000000000007', 'preview') on conflict do nothing; end if; end \$\$" >/dev/null
[ -n "$BOOKING_ID" ] && [ -n "$MATCH_ID" ] || { echo "preview fixtures failed (booking=$BOOKING_ID match=$MATCH_ID)"; exit 2; }
# with M12 (#199): two fee-online bookings, one with the fee kept and one cancelled by the club with the fee owed back
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 -f supabase/tests/web_e2e/preview_fees.sql >/dev/null || { echo "fee fixtures failed"; exit 2; }
FEES=$($PSQL -At -d "$API_DB" -c "select count(*) from bookings where id in ('e2e0f000-0000-4000-8000-000000000001', 'e2e0f000-0000-4000-8000-000000000002')")
export PREVIEW_IDS="{\"fees\":$([ "$FEES" = 2 ] && echo true || echo false),\"booking\":\"$BOOKING_ID\",\"match\":\"$MATCH_ID\",\"day\":\"$DAY\",\"player\":\"e2e00000-0000-4000-8000-000000000005\",\"staff\":\"e2e00000-0000-4000-8000-000000000001\",\"admin\":\"e2e00000-0000-4000-8000-000000000007\"}"
# visual review fixtures (local scratch only): Joe has joined Omar's game and the two have chatted, yesterday and today
$PSQL -q -d "$API_DB" -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "chat fixtures failed"; exit 2; }
set session_replication_role = replica;
insert into match_players (match_id, profile_id, status) values ('$MATCH_ID', 'e2e00000-0000-4000-8000-000000000006', 'accepted') on conflict do nothing;
-- 0121: every message carries its conversation sequence number (written by a trigger, off in replica mode here):
-- given explicitly, after the match's existing ones, and the conversation head moved with it
insert into match_messages (match_id, profile_id, body, created_at, seq) values
  ('$MATCH_ID', 'e2e00000-0000-4000-8000-000000000005', 'Court is booked for 20:00. Who has balls?', now() - interval '1 day 2 hours', (select coalesce(max(seq), 0) from match_messages where match_id = '$MATCH_ID') + 1),
  ('$MATCH_ID', 'e2e00000-0000-4000-8000-000000000006', 'I can bring a new can.', now() - interval '1 day 1 hour 50 minutes', (select coalesce(max(seq), 0) from match_messages where match_id = '$MATCH_ID') + 2),
  ('$MATCH_ID', 'e2e00000-0000-4000-8000-000000000006', 'Is it doubles or singles?', now() - interval '1 day 1 hour 49 minutes', (select coalesce(max(seq), 0) from match_messages where match_id = '$MATCH_ID') + 3),
  ('$MATCH_ID', 'e2e00000-0000-4000-8000-000000000005', 'Doubles. One more player and we are full.', now() - interval '40 minutes', (select coalesce(max(seq), 0) from match_messages where match_id = '$MATCH_ID') + 4),
  ('$MATCH_ID', 'e2e00000-0000-4000-8000-000000000006', 'See you at the desk at 19:50.', now() - interval '12 minutes', (select coalesce(max(seq), 0) from match_messages where match_id = '$MATCH_ID') + 5);
insert into conversation_heads (match_id, last_seq) select '$MATCH_ID', max(seq) from match_messages where match_id = '$MATCH_ID'
on conflict (match_id) do update set last_seq = excluded.last_seq;
-- a booking the club made at its desk for Omar with no price on it (four days ahead): the Bookings row and the booking
-- page must say "Pay at the club" and "Set by the club", never "$0" (Aux, #199)
insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, price_usd, fee_usd, created_by)
select c.id, k.id, 'e2e00000-0000-4000-8000-000000000005', 'confirmed', 'staff',
       (((now() at time zone 'Asia/Beirut')::date + 4) + time '19:00') at time zone 'Asia/Beirut',
       (((now() at time zone 'Asia/Beirut')::date + 4) + time '20:00') at time zone 'Asia/Beirut', null, 0, 'e2e00000-0000-4000-8000-000000000001'
from clubs c join courts k on k.club_id = c.id where c.slug = 'batroun' and k.name = 'Padel 3';
-- populated Games, Coaches and Notifications for the visual review (made-up people, local only)
with c as (select id from clubs where slug = 'batroun'), d as (select (now() at time zone 'Asia/Beirut')::date as t)
insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode, level_min, level_max, note)
select c.id, x.sport, x.org::uuid, ((d.t + x.dd) + x.tm) at time zone 'Asia/Beirut', ((d.t + x.dd) + x.tm + x.len) at time zone 'Asia/Beirut', x.need, 'open', x.mode, x.lmin, x.lmax, x.note
from c, d, (values
  ('padel', 'e2e00000-0000-4000-8000-000000000007', 1, time '19:00', interval '90 minutes', 4, 'open', 3, 4, 'Friendly doubles after work'),
  ('tennis', 'e2e00000-0000-4000-8000-000000000008', 2, time '18:00', interval '60 minutes', 2, 'approval', 4, 5, 'Singles, steady rallies'),
  ('padel', 'e2e00000-0000-4000-8000-000000000008', 3, time '20:30', interval '90 minutes', 4, 'open', 2, 3, 'Relaxed game, all welcome'),
  ('padel', 'e2e00000-0000-4000-8000-000000000007', 5, time '17:00', interval '90 minutes', 4, 'approval', 4, 5, null)
) as x(sport, org, dd, tm, len, need, mode, lmin, lmax, note);
insert into match_players (match_id, profile_id, status)
select m.id, m.organizer_id, 'accepted' from matches m where m.organizer_id in ('e2e00000-0000-4000-8000-000000000007', 'e2e00000-0000-4000-8000-000000000008') on conflict do nothing;
insert into match_players (match_id, profile_id, status)
select m.id, 'e2e00000-0000-4000-8000-000000000006', 'accepted' from matches m where m.organizer_id = 'e2e00000-0000-4000-8000-000000000007' and m.note = 'Friendly doubles after work' on conflict do nothing;
insert into coaches (profile_id, sports, price_usd, bio, whatsapp, active) values
  ('e2e00000-0000-4000-8000-000000000007', '{padel}', 35, 'Padel coach for beginners and improvers. Technique, positioning and match play.', '+96170000007', true),
  ('e2e00000-0000-4000-8000-000000000008', '{tennis,padel}', 40, 'Former club champion. Private and small-group lessons in English, French and Arabic.', '+96170000008', true)
on conflict do nothing;
insert into coach_clubs (coach_id, club_id, status) select k.id, c.id, 'approved' from coaches k, clubs c where c.slug = 'batroun' and k.profile_id in ('e2e00000-0000-4000-8000-000000000007', 'e2e00000-0000-4000-8000-000000000008') on conflict do nothing;
insert into notifications (profile_id, kind, match_id, actor_id, body, created_at, read_at) values
  ('e2e00000-0000-4000-8000-000000000005', 'match_message', '$MATCH_ID', 'e2e00000-0000-4000-8000-000000000006', 'New message from Joe Joiner', now() - interval '12 minutes', null),
  ('e2e00000-0000-4000-8000-000000000005', 'join_request', '$MATCH_ID', 'e2e00000-0000-4000-8000-000000000008', 'Jad Joiner asked to join your match', now() - interval '35 minutes', null),
  ('e2e00000-0000-4000-8000-000000000005', 'player_joined', '$MATCH_ID', 'e2e00000-0000-4000-8000-000000000006', 'Joe Joiner joined your match', now() - interval '1 day 2 hours', now() - interval '1 day'),
  ('e2e00000-0000-4000-8000-000000000005', 'match_cancelled', null, 'e2e00000-0000-4000-8000-000000000007', 'Match cancelled by the organizer', now() - interval '2 days', now() - interval '2 days');
SQL
NOPRICE=$($PSQL -At -d "$API_DB" -c "select id from bookings where player_id = 'e2e00000-0000-4000-8000-000000000005' and price_usd is null and source = 'staff' limit 1")
[ -n "$NOPRICE" ] || { echo "no-price fixture failed"; exit 2; }
export PREVIEW_IDS="${PREVIEW_IDS%\}},\"noprice\":\"$NOPRICE\"}"
node supabase/tests/web_e2e/visual_snap.mjs
