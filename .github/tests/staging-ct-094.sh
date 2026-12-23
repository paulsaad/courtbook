#!/usr/bin/env bash
# Rehearsal of the staging ct-094 step (.github/scripts/ct-094.sh), LOCALLY: a scratch copy of club090 (s9) with
# s10–s13 applied (0154–0162), made to look like staging (staging_meta marker, 0161 then 0162 recorded in turn, Supabase's auth columns and
# session tables, a real person with an e-mail account), and the local stand-in for Supabase Auth's admin API.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> bash .github/tests/staging-ct-094.sh
set -u
cd "$(dirname "$0")/../.." || exit 2
S=ct094_staging; FAILS=0; n=0; PORT=54996; TMP=$(mktemp -d)
cleanup() { [ -n "${MOCK:-}" ] && kill "$MOCK" 2>/dev/null; rm -rf "$TMP" "/tmp/fake-auth-$PORT.mode"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1; }
trap cleanup EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); sed 's/^/        | /' "$TMP/last.out" | tail -6; fi; }
q() { psql -X -At -d $S -c "$1" 2>&1; }
DBL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:${PGPORT:-5432}/$S?sslmode=disable"
b64() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
KEY_OK="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"pwznauyioqykdwodwpvx","role":"service_role"}').c2ln"
run() { env DB="${XDB:-$DBL}" STAGING_SUPABASE_URL=https://pwznauyioqykdwodwpvx.supabase.co STAGING_SERVICE_ROLE_KEY="$KEY_OK" \
          FX_REHEARSAL=1 FX_API_BASE="http://127.0.0.1:$PORT" OP="$1" AUTHORIZE="${2:-}" bash .github/scripts/ct-094.sh > "$TMP/last.out" 2>&1; }
has() { grep -q "$1" "$TMP/last.out"; }
outside() { q "select md5(concat_ws('|',
  (select string_agg(to_jsonb(b)::text, '|' order by b.id) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation is null),
  (select string_agg(to_jsonb(c)::text, '|' order by c.id) from clubs c where c.fixture_generation is null),
  (select string_agg(to_jsonb(s)::text, '|' order by s.club_id, s.profile_id) from club_staff s join clubs c on c.id = s.club_id where c.fixture_generation is null),
  (select string_agg(u.id::text || coalesce(u.email, ''), '|' order by u.id) from auth.users u where u.id::text not like 'c0940000%')))"; }
SU="set up the closed-test environment on staging"; RF="refresh the closed-test environment on staging"; RM="remove the closed-test environment on staging"

psql -q -d postgres -c "drop database if exists $S" -c "create database $S template club090" >/dev/null || exit 2
q "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql; do
  psql -X -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$TMP/m.err" || { echo "$f did not apply"; head -3 "$TMP/m.err"; exit 2; }
done
q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now()); insert into staging_meta.applied values ('0160_coaching_chat_lifecycle.sql', 'rehearsal')" >/dev/null
q "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists created_at timestamptz default now(), add column if not exists encrypted_password text, add column if not exists phone text, add column if not exists banned_until timestamptz, add column if not exists last_sign_in_at timestamptz" >/dev/null
q "create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz default now());
   create table auth.refresh_tokens (id bigserial primary key, token text, user_id varchar(255), session_id uuid references auth.sessions(id) on delete cascade, revoked boolean default false)" >/dev/null
q "insert into auth.users (id, email, email_confirmed_at) values ('11111111-2222-4333-8444-555555555555', 'real.person@example.test', now())" >/dev/null
node .github/tests/fake-auth-admin.mjs $PORT "$DBL" "$KEY_OK" & MOCK=$!; printf '' > "/tmp/fake-auth-$PORT.mode"
for _ in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done   # CI: wait until the stand-in listens
OUT0=$(outside)

run setup "set up ct"; ok "R1 setup with another phrase: refused" $(has "needs authorize exactly" && echo 0 || echo 1)
XDB="postgresql://postgres.lgujfbwunokobjxlvpuf:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" run setup "$SU"; ok "R2 a live address: refused" $(has "LIVE project" && echo 0 || echo 1)
run setup "$SU"; ok "R3 staging below s12 (0161 not recorded): refused before any sign-in" $(has "not at stage s12" && [ "$(q "select count(*) from auth.users where id::text like 'c094%'")" = 0 ] && echo 0 || echo 1)
q "insert into staging_meta.applied values ('0161_s12_internal_helper_grants.sql', 'rehearsal')" >/dev/null
run setup "$SU"; ok "R3b s12 recorded but 0162 not recorded: refused before any sign-in" $(has "not at stage s13" && [ "$(q "select count(*) from auth.users where id::text like 'c094%'")" = 0 ] && echo 0 || echo 1)
# R3c: setup.sql's own guard, inside the database: with coaches_block_guard() put back as it was before 0162 (the s9
# template's 0148 body), setup.sql refuses even as a marked local scratch run; the 0162 body is restored afterwards
OLD=$(psql -X -At -d club090 -c "select pg_get_functiondef('coaches_block_guard()'::regprocedure)")
NEW=$(q "select pg_get_functiondef('coaches_block_guard()'::regprocedure)")
psql -X -q -d $S -c "$OLD" >/dev/null
V=""; for r in owner desk coach1 coach2 coach3 coach4 coach5 coach6 player1 player2 player3 player4 player5 player6; do V="$V -v $r=c0940000-0000-4000-8000-000000000099"; done
# shellcheck disable=SC2086
psql -X -q -d $S $V -c "set courtbook.fixture_target = 'local-disposable'" -f supabase/fixtures/ct-094/setup.sql > "$TMP/last.out" 2>&1
psql -X -q -d $S -c "$NEW" >/dev/null
ok "R3c setup.sql with the pre-0162 guard: refused inside the database" $(has "lacks 0162" && [ "$(q "select count(*) from clubs where fixture_generation = 'dfx-094-ct.1-g1'")" = 0 ] && q "select pg_get_functiondef('coaches_block_guard()'::regprocedure)" | grep -q independent_at && echo 0 || echo 1)
q "insert into staging_meta.applied values ('0162_s13_internal_helper_grants.sql', 'rehearsal')" >/dev/null
cp supabase/fixtures/ct-094/refresh.sql "$TMP/r.bak"; echo "-- edited" >> supabase/fixtures/ct-094/refresh.sql
run setup "$SU"; rc=$?; cp "$TMP/r.bak" supabase/fixtures/ct-094/refresh.sql
ok "R4 an edited refresh.sql: refused" $([ $rc -ne 0 ] && has "not the reviewed file" && echo 0 || echo 1)
q "update auth.users set email = 'matchslot.contact+ct-player3@gmail.com' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
run setup "$SU"; ok "R5 a real account already uses a closed-test address: refused before any sign-in" $(has "another account already uses" && [ "$(q "select count(*) from auth.users where id::text like 'c094%'")" = 0 ] && echo 0 || echo 1)
q "update auth.users set email = 'real.person@example.test' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
printf 'fail:POST:3' > "/tmp/fake-auth-$PORT.mode"; run setup "$SU"; rc=$?; printf '' > "/tmp/fake-auth-$PORT.mode"
ok "S1 an API outage after three sign-ins: stops, says so, no closed-test data" $([ $rc -ne 0 ] && has "create failed" && [ "$(q "select count(*) from clubs where fixture_generation = 'dfx-094-ct.1-g1'")" = 0 ] && echo 0 || echo 1)
q "update auth.users set last_sign_in_at = now() where id = 'c0940000-0000-4000-8000-000000000003'" >/dev/null
run setup "$SU"; ok "S1b an existing closed-test sign-in that was used: refused before any change" $(has "has already been used" && [ "$(q "select count(*) from auth.users where id::text like 'c094%'")" = 3 ] && [ "$(q "select count(*) from clubs where slug like 'ct-%'")" = 0 ] && echo 0 || echo 1)
q "update auth.users set last_sign_in_at = null where id = 'c0940000-0000-4000-8000-000000000003'; insert into auth.sessions (user_id) values ('c0940000-0000-4000-8000-000000000003')" >/dev/null
run setup "$SU"; ok "S1c the same with an open session: refused" $(has "has already been used" && echo 0 || echo 1)
q "delete from auth.sessions where user_id = 'c0940000-0000-4000-8000-000000000003'" >/dev/null
run setup "$SU"; ok "S2 setup again: 14 sign-ins finished, clubs set up, refreshed, verified" $(has "ct-094 setup: done and verified" && has "verify PASS: 14 of 14" && has "6 clubs, 18 courts, 6 coaches" && echo 0 || echo 1)
ok "S3 the fourteen sign-ins: confirmed, no phone, and no password sent by us (only Supabase's own random one, as on staging #426)" $([ "$(q "select count(*) from auth.users where id::text like 'c094%' and encrypted_password = 'server-random' and coalesce(phone, '') = '' and email_confirmed_at is not null")" = 14 ] && echo 0 || echo 1)
run setup "$SU"; ok "S4 a second setup: refused (the clubs exist)" $(has "exist already" && echo 0 || echo 1)
run verify; ok "S5 verify: 14/14, read only" $(has "verify PASS: 14 of 14" && echo 0 || echo 1)
W0=$(q "select count(*) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation = 'dfx-094-ct.1-g1'")
run refresh "$RF"; ok "S6 refresh the same day: nothing added" $(has "0 desk walk-ins added" && has "0 games posted" && has "refresh: done and verified" && [ "$(q "select count(*) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation = 'dfx-094-ct.1-g1'")" = "$W0" ] && echo 0 || echo 1)
# a tester's booking on a slot the next refresh would use: the refresh skips it, the tester's booking is untouched
CL=$(q "select id from clubs where slug = 'ct-north-coast-padel'"); CT=$(q "select id from courts where club_id = '$CL' order by sort limit 1")
q "delete from bookings where club_id = '$CL' and source = 'staff' and (start_at at time zone 'Asia/Beirut')::date = (now() at time zone 'Asia/Beirut')::date + 3" >/dev/null
TB=$(q "with s as (select ((((now() at time zone 'Asia/Beirut')::date + 3) + make_time(18 + ((1 + 3) % 4), 0, 0)) at time zone 'Asia/Beirut') as t)
  insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, price_usd, fee_usd, created_by)
  select '$CL', '$CT', '11111111-2222-4333-8444-555555555555', 'confirmed', 'app', s.t, s.t + interval '60 minutes', 40, 0, '11111111-2222-4333-8444-555555555555' from s returning id" 2>&1 | head -1)
run refresh "$RF"; ok "S7 a tester holds a slot the refresh wanted: skipped, the tester's booking untouched, the day refilled elsewhere" $(has "refresh: done and verified" && grep -q "slots skipped" "$TMP/last.out" && [ "$(q "select status from bookings where id = '$TB'")" = confirmed ] && [ "$(q "select count(*) from bookings where club_id = '$CL' and source = 'staff' and (start_at at time zone 'Asia/Beirut')::date = (now() at time zone 'Asia/Beirut')::date + 3")" -ge 2 ] && echo 0 || echo 1)
# 20 Dec: post_match allows ten upcoming games per organizer. Five test players at that limit (filler games three weeks
# out), one club's test games gone: the refresh gives all four to the one player with room. Then all six at the limit:
# the four games are skipped (the rest of the refresh stands) and verify reports the club short of games.
ZG=$(q "select id from clubs where slug = 'ct-zgharta-five'")
fill() { q "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, join_mode, note)
  select '$ZG', 'football', p::uuid, now() + interval '21 days' + g * interval '2 hours', now() + interval '21 days' + g * interval '2 hours' + interval '90 minutes', 3, 'open', 'ct-fill'
  from unnest(string_to_array('$1', ' ')) p, generate_series(1, 10) g
  where g > (select count(*) from matches x where x.organizer_id = p::uuid and x.status <> 'cancelled' and x.start_at > now())" >/dev/null; }
regame() { q "update matches set status = 'cancelled' where club_id = '$CL' and coalesce(note, '') <> 'ct-fill' and start_at > now() and status <> 'cancelled'" >/dev/null; }
P='c0940000-0000-4000-8000-0000000000'
regame; fill "${P}09 ${P}10 ${P}11 ${P}13 ${P}14"
run refresh "$RF"; ok "S7b five test players at the ten-game limit: the refresh gives the four new games to the sixth" $(has "refresh: done and verified" && has "4 games posted, 0 games skipped" && [ "$(q "select count(distinct organizer_id) || '/' || min(organizer_id::text) from matches where club_id = '$CL' and start_at > now() and status <> 'cancelled' and coalesce(note, '') <> 'ct-fill'")" = "1/${P}12" ] && echo 0 || echo 1)
regame; fill "${P}12"
run refresh "$RF"; ok "S7c all six at the limit: the games are skipped (not the refresh), and verify says so (check 8), the tester's booking untouched" $(has "0 games posted, 4 games skipped" && has "verify FAILED: 8 " && has "refreshed, but verify failed" && [ "$(q "select status from bookings where id = '$TB'")" = confirmed ] && echo 0 || echo 1)
q "update matches set status = 'cancelled' where note = 'ct-fill'" >/dev/null; run refresh "$RF"
q "insert into auth.sessions (user_id) values ('c0940000-0000-4000-8000-000000000001'), ('c0940000-0000-4000-8000-000000000009')" >/dev/null
run check; ok "S8 check: 6 clubs live, 14 sign-ins, 2 sessions, 1 tester booking" $(has "closed-test clubs live: 6, sign-ins: 14 (confirmed, no phone: 14, ever signed in: 0, profiles: 14, staff rows: 12, coach rows: 6), profiles already using a tester number +91 00000 000NN: 0, open sessions: 2, upcoming tester bookings: 1" && echo 0 || echo 1)
ok "S8b check shows what the refresh made: walk-ins, open games, six listed coaches" $(grep -Eq "upcoming walk-ins: [1-9][0-9]*, last walk-in day: [0-9]{4}-[0-9]{2}-[0-9]{2}, upcoming open games: [1-9][0-9]*, listed test coaches: 6" "$TMP/last.out" && echo 0 || echo 1)
# S8c (Paul WS4, 23 Dec): coaching stays bookable all campaign without any refresh: the six test coaches' hours are
# weekly rules (availability_rules), so every coach offers free times on most days of the next 28 (coach_free_times as a
# signed-in player, the call the app makes), not only on the refresh's fourteen.
CF=$(psql -X -At -d $S -c "begin" -c "set local role authenticated" -c "select set_config('request.jwt.claim.sub', 'c0940000-0000-4000-8000-000000000009', true)" \
  -c "select string_agg(n::text, ',' order by n) from (select c.id, (select count(distinct (f.starts_at at time zone 'Asia/Beirut')::date) from coach_free_times(c.id, null, (now() at time zone 'Asia/Beirut')::date, 28) f) n from coaches c where c.profile_id::text like 'c0940000-%' and c.active) x" -c "rollback" 2>&1 | grep -E '^[0-9,]+$' | tail -1)
ok "S8c six test coaches offer free times on at least 8 of the next 28 days each (two or more weekdays every week), with no refresh ($CF)" $(python3 -c "import sys; v=[int(x) for x in '$CF'.split(',') if x]; sys.exit(0 if len(v)==6 and min(v)>=8 else 1)" && echo 0 || echo 1)
run remove "$RM"; ok "S9 remove: clubs hidden, sessions ended, the tester's booking cancelled by the club" $(has "clubs hidden, sessions ended" && [ "$(q "select count(*) from auth.sessions")" = 0 ] && [ "$(q "select status || '/' || cancelled_cause from bookings where id = '$TB'")" = "cancelled/club" ] && echo 0 || echo 1)
run verify; ok "S10 verify after removal: fails" $(has "verify FAILED" && echo 0 || echo 1)
ok "S11 real data unchanged throughout (bookings, clubs, staff, sign-ins outside the closed test)" $([ "$(outside)" = "$OUT0" ] && echo 0 || echo 1)
echo "staging ct-094 rehearsal: $((n - FAILS)) of $n passed"; [ $FAILS = 0 ]
