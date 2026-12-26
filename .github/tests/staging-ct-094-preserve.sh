#!/usr/bin/env bash
# ct-094: what testers create survives every refresh (Main, 20 Dec). LOCAL ONLY, on a disposable copy built like
# staging-ct-094.sh (club090 + 0154–0162, staging marker, Supabase auth columns, the Auth admin stand-in).
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> bash .github/tests/staging-ct-094-preserve.sh
#
# Two testers act through the same calls the app makes (reserve_quoted, cancel_booking, post_match, join_match, chat
# inserts under RLS, report_content, set_club_favourite, block_player, hide_match), plus a held booking, a photo and
# preferences. A "tester footprint" (every row in public and auth that names a tester, a tester's booking or a game a
# tester is in) is hashed before and after each step:
#   P1 same-day refresh   P2 refresh 7 days later   P3 again the same day   P4 14 days later (end of the test)
#   P5 a refresh killed half-way (rolled back), then retried
# and real concurrent sessions (refresh held open inside its transaction, or a tester's transaction held open):
#   C1 refresh first, tester books the slot it took / another slot   C2 tester first, refresh second
#   C3 cancellation, desk booking, game creation and joining a game during a refresh   C4 two refreshes at once
# Time moves by shifting every date and time in the copy back (triggers off for that step only), which is the same
# as the clock moving forward; the refresh itself runs unmodified, except that P5 and C1/C3/C4 use a copy that
# sleeps just before its COMMIT, so other sessions meet its uncommitted rows.
set -u
cd "$(dirname "$0")/../.." || exit 2
S=ct094_preserve; FAILS=0; n=0; PORT=54997; TMP=$(mktemp -d)
cleanup() { [ -n "${MOCK:-}" ] && kill "$MOCK" 2>/dev/null; jobs -p | xargs -r kill 2>/dev/null; rm -rf "$TMP" "/tmp/fake-auth-$PORT.mode"
            [ -n "${KEEP:-}" ] || psql -q -d postgres -c "drop database if exists $S with (force)" >/dev/null 2>&1; }
trap cleanup EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); [ -f "$TMP/last.out" ] && sed 's/^/        | /' "$TMP/last.out" | tail -8; fi; }
q() { psql -X -At -d $S -c "$1" 2>&1; }
# as a signed-in user, the way PostgREST runs an RPC (role authenticated, the user's id as auth.uid())
as() { psql -X -At -d $S -c "set role authenticated" -c "set request.jwt.claim.sub = '$1'" -c "$2" 2>&1 | grep -v '^SET$'; }
DBL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:${PGPORT:-5432}/$S?sslmode=disable"
b64() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
KEY_OK="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"pwznauyioqykdwodwpvx","role":"service_role"}').c2ln"
run() { env DB="$DBL" STAGING_SUPABASE_URL=https://pwznauyioqykdwodwpvx.supabase.co STAGING_SERVICE_ROLE_KEY="$KEY_OK" \
          FX_REHEARSAL=1 FX_API_BASE="http://127.0.0.1:$PORT" OP="$1" AUTHORIZE="${2:-}" bash .github/scripts/ct-094.sh > "$TMP/last.out" 2>&1; }
has() { grep -q "$1" "$TMP/last.out"; }
SU="set up the closed-test environment on staging"; RF="refresh the closed-test environment on staging"
FX=dfx-094-ct.1-g1; TZ=Asia/Beirut

psql -q -d postgres -c "drop database if exists $S with (force)" -c "create database $S template club090" >/dev/null || exit 2
q "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-9]_*.sql; do
  psql -X -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$TMP/m.err" || { echo "$f did not apply"; head -3 "$TMP/m.err"; exit 2; }
done
q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now());
   insert into staging_meta.applied values ('0161_s12_internal_helper_grants.sql', 'rehearsal'), ('0162_s13_internal_helper_grants.sql', 'rehearsal')" >/dev/null
q "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists created_at timestamptz default now(), add column if not exists encrypted_password text, add column if not exists phone text, add column if not exists banned_until timestamptz, add column if not exists last_sign_in_at timestamptz" >/dev/null
q "create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz default now());
   create table auth.refresh_tokens (id bigserial primary key, token text, user_id varchar(255), session_id uuid references auth.sessions(id) on delete cascade, revoked boolean default false)" >/dev/null
node .github/tests/fake-auth-admin.mjs $PORT "$DBL" "$KEY_OK" & MOCK=$!; printf '' > "/tmp/fake-auth-$PORT.mode"
for _ in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
run setup "$SU"; ok "S0 setup (ct-094.sh, as on staging #428): verified 14/14" $(has "verify PASS: 14 of 14" && echo 0 || echo 1)
IDS=$(DB="$DBL" node .github/scripts/ct-094/accounts.mjs ids)

# ---- test helpers, in their own schema of this scratch copy only -------------------------------------------------
q "create schema zz;
create table zz.ids (id uuid primary key);
-- every row in public and auth whose JSON names one of zz.ids: count and hash, per table
create function zz.footprint() returns table (tbl text, n bigint, h text) language plpgsql as \$f\$
declare r record; pat text[];
begin
  select array_agg('%' || id || '%') into pat from zz.ids;
  for r in select c.oid::regclass as t from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname in ('public', 'auth') and c.relkind = 'r' order by 1 loop
    return query execute format('select %L::text, count(*), md5(coalesce(string_agg(x, %L order by x), %L))
                                 from (select to_jsonb(t)::text x from %s t) s where x like any (\$1)', r.t, '|', '', r.t) using pat;
  end loop;
end \$f\$;
create function zz.fp() returns text language sql as \$f\$ select md5(string_agg(tbl || ':' || n || ':' || h, ',' order by tbl)) from zz.footprint() where n > 0 \$f\$;
create function zz.fp_rows() returns bigint language sql as \$f\$ select sum(n)::bigint from zz.footprint() \$f\$;
-- the clock moves forward by p days: every date and time in public and auth moves back by p days (triggers off)
create function zz.shift(p int) returns void language plpgsql as \$f\$
declare r record; sets text; ord text; k record; i interval := make_interval(days => p);
begin
  set local session_replication_role = replica;
  for r in select c.table_schema s, c.table_name t,
                  string_agg(case when c.data_type = 'date' then format('%I = %I - %s', c.column_name, c.column_name, p)
                                  when c.data_type = 'tstzrange' then format('%I = tstzrange(lower(%I) - %L::interval, upper(%I) - %L::interval, ''[)'')', c.column_name, c.column_name, i, c.column_name, i)
                                  else format('%I = %I - %L::interval', c.column_name, c.column_name, i) end, ', ') sets,
                  coalesce(max(c.column_name) filter (where c.column_name in ('start_at', 'on_date', 'day')), min(c.column_name)) first_col
           from information_schema.columns c join information_schema.tables tb using (table_schema, table_name)
           where c.table_schema in ('public', 'auth') and tb.table_type = 'BASE TABLE' and c.is_generated = 'NEVER'
             and c.data_type in ('timestamp with time zone', 'timestamp without time zone', 'date', 'tstzrange')
           group by 1, 2 loop
    begin
      execute format('update %I.%I set %s', r.s, r.t, r.sets);
    exception when exclusion_violation or unique_violation then
      -- earliest first, so each row moves into space already vacated
      for k in execute format('select ctid c from %I.%I order by %I nulls first', r.s, r.t, r.first_col) loop
        execute format('update %I.%I set %s where ctid = %L', r.s, r.t, r.sets, k.c);
      end loop;
    end;
  end loop;
end \$f\$;
-- no two active bookings overlap on one court (what the exclusion constraint guarantees)
create function zz.overlaps() returns bigint language sql as \$f\$
  select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
  where a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending') \$f\$;" > "$TMP/last.out"
ok "S1 helpers in the scratch copy" $([ "$(q "select count(*) from pg_proc where pronamespace = 'zz'::regnamespace")" = 5 ] && echo 0 || echo 1)

# ---- two testers and what they do ---------------------------------------------------------------------------------
T1=7e570000-0000-4000-8000-000000000001; T2=7e570000-0000-4000-8000-000000000002
q "insert into auth.users (id, email, email_confirmed_at) values ('$T1', 'tester01@99tests.example', now()), ('$T2', 'tester02@99tests.example', now());
   insert into profiles (id) values ('$T1'), ('$T2') on conflict do nothing;
   update profiles set name = 'Tester One', phone = '+910000000001' where id = '$T1';
   update profiles set name = 'Tester Two', phone = '+910000000002' where id = '$T2';
   insert into auth.sessions (user_id) values ('$T1'), ('$T2')" > "$TMP/last.out"
for u in $T1 $T2; do for c in "confirm_age(true, 'app')" "accept_community_rules()" "accept_photo_rules()"; do as $u "select $c" >/dev/null; done; done
KP=$(q "select id from clubs where slug = 'ct-kousba-padel'"); NC=$(q "select id from clubs where slug = 'ct-north-coast-padel'")
KP1=$(q "select id from courts where club_id = '$KP' and active order by sort limit 1"); KP2=$(q "select id from courts where club_id = '$KP' and active order by sort offset 1 limit 1")
NC1=$(q "select id from courts where club_id = '$NC' and active order by sort limit 1")
at() { echo "((((now() at time zone '$TZ')::date + $1) + time '$2') at time zone '$TZ')"; }   # day offset, club time
rq() { as "$1" "select r->>'result' || '|' || coalesce(r->>'booking_id', '') from (select reserve_quoted('$2', $3, $4, gen_random_uuid(), booking_quote('$2', $3, $4)) r) x"; }
B1=$(rq $T1 "$KP2" "$(at 3 '12:00')" "$(at 3 '13:30')"); B1=${B1#booked|}
B2=$(rq $T1 "$KP2" "$(at 4 '12:00')" "$(at 4 '13:00')"); B2=${B2#booked|}; as $T1 "select cancel_booking('$B2', false)" >/dev/null
B3=$(rq $T2 "$NC1" "$(at 5 '11:00')" "$(at 5 '12:00')"); B3=${B3#booked|}
M1=$(as $T1 "select post_match('$KP', 'padel', $(at 4 '18:00'), $(at 4 '19:30'), 2, 6, 3, 'tester game', null, 'open')")
as $T2 "select join_match('$M1')" >/dev/null
MF=$(q "select m.id from matches m where m.club_id = '$NC' and m.organizer_id::text like 'c0940000%' and m.status = 'open' order by m.start_at limit 1")
as $T2 "select join_match('$MF')" >/dev/null
as $T1 "insert into match_messages (id, match_id, profile_id, body) values (gen_random_uuid(), '$M1', '$T1', 'see you there')" >/dev/null
as $T2 "insert into match_messages (id, match_id, profile_id, body) values (gen_random_uuid(), '$M1', '$T2', 'great')" >/dev/null
as $T2 "insert into match_messages (id, match_id, profile_id, body) values (gen_random_uuid(), '$MF', '$T2', 'hi from a tester')" >/dev/null
as $T1 "select report_content('game', '$MF', 'other', 'rehearsal report')" >/dev/null
as $T1 "select set_club_favourite('$KP', true)" >/dev/null
as $T2 "select hide_match('$M1', false)" >/dev/null
as $T1 "select block_player('$T2')" >/dev/null
q "insert into player_photos (profile_id, image, width, height, version) values ('$T1', '\\x89504e47'::bytea, 256, 256, 1);
   insert into player_levels (profile_id, sport, level, guide_version) values ('$T1', 'padel', 4, 'v1');
   insert into player_prefs (profile_id, last_governorate) values ('$T1', 'north')" >/dev/null
q "insert into zz.ids select unnest(array['$T1', '$T2']::uuid[]) union select id from bookings where player_id in ('$T1', '$T2')
   union select '$M1'::uuid union select '$MF'::uuid on conflict do nothing" >/dev/null
{ echo "B1=$B1 B2=$B2 B3=$B3 M1=$M1 MF=$MF"; q "select status from bookings where id::text in ('$B1', '$B2', '$B3')"
  q "select (select count(*) from match_players where profile_id in ('$T1', '$T2')), (select count(*) from match_messages where profile_id in ('$T1', '$T2')), (select count(*) from reports where reporter_id = '$T1'), (select count(*) from club_favourites where profile_id = '$T1'), (select count(*) from player_blocks where blocker_id = '$T1')"; } > "$TMP/last.out"
ok "T0 tester activity through the app's calls: 2 confirmed, 1 cancelled; a game with a second tester; a tester in a test game; chat; report; favourite; block; photo; preferences" \
   $([ "$(q "select string_agg(status::text, ',' order by status::text) from bookings where id in ('$B1', '$B2', '$B3')")" = "cancelled,confirmed,confirmed" ] \
      && [ "$(q "select count(*) from match_players where profile_id in ('$T1', '$T2')")" = 2 ] && [ "$(q "select count(*) from match_messages where profile_id in ('$T1', '$T2')")" = 3 ] \
      && [ "$(q "select count(*) from reports where reporter_id = '$T1'")" = 1 ] && [ "$(q "select count(*) from club_favourites where profile_id = '$T1'")" = 1 ] \
      && [ "$(q "select count(*) from player_blocks where blocker_id = '$T1'")" = 1 ] && echo 0 || echo 1)
fixture_staff() { q "select md5(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text)) from (select * from club_staff where profile_id::text like 'c0940000%' union all select cs.* from club_staff cs join clubs c on c.id = cs.club_id where c.fixture_generation = '$FX') x"; }
fixture_coach() { q "select md5(string_agg(to_jsonb(c)::text, '|' order by c.profile_id)) from coaches c where c.profile_id::text like 'c0940000%'"; }
tester_notices() { q "select (select count(*) from notifications where profile_id in ('$T1', '$T2')) || '/' || (select count(*) from notice_outbox where to_jsonb(notice_outbox)::text like '%$T1%' or to_jsonb(notice_outbox)::text like '%$T2%') || '/' || (select count(*) from push_outbox)"; }
REFRESH=(psql -X -q -d $S -v ON_ERROR_STOP=1 $IDS -c "select set_config('courtbook.fixture_target', 'staging-reviewed', false), set_config('courtbook.fixture_authorized', '$RF', false)" -f)
sed 's/^commit;$/select pg_sleep(4);\ncommit;/' supabase/fixtures/ct-094/refresh.sql > "$TMP/refresh-slow.sql"
grep -q "pg_sleep(4)" "$TMP/refresh-slow.sql" || { echo "could not make the slow copy"; exit 2; }
fixture_count() { q "select (select count(*) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation = '$FX' and b.source = 'staff') || '/' || (select count(*) from matches m join clubs c on c.id = m.club_id where c.fixture_generation = '$FX' and m.organizer_id::text like 'c0940000%')"; }
new_rows_fixture_only() {   # every booking, game and membership created by this refresh belongs to a fixture account
  q "select (select count(*) from bookings where created_at >= '$1' and coalesce(created_by::text, '') not like 'c0940000%')
          + (select count(*) from matches where created_at >= '$1' and organizer_id::text not like 'c0940000%')
          + (select count(*) from match_players where joined_at >= '$1' and profile_id::text not like 'c0940000%')"; }

advance() { q "select zz.shift($1)" > "$TMP/shift.out"
  grep -q ERROR "$TMP/shift.out" && { echo "FAIL  the clock could not move $1 days:"; cat "$TMP/shift.out"; exit 1; }; return 0; }
check_round() {   # label; runs the refresh; footprint, staff, coaches and notices unchanged; fixture-only additions
  local label=$1 f0 s0 c0 n0 t0
  q "select tbl, n, h from zz.footprint() where n > 0 order by 1" > "$TMP/fp0"; q "select to_jsonb(b) from bookings b where id in (select id from zz.ids) order by id" > "$TMP/bk0"; f0=$(q "select zz.fp()"); s0=$(fixture_staff); c0=$(fixture_coach); n0=$(tester_notices); t0=$(q "select clock_timestamp()")
  run refresh "$RF"; q "select tbl, n, h from zz.footprint() where n > 0 order by 1" > "$TMP/fp1"; diff "$TMP/fp0" "$TMP/fp1" >> "$TMP/last.out"; q "select to_jsonb(b) from bookings b where id in (select id from zz.ids) order by id" > "$TMP/bk1"; diff "$TMP/bk0" "$TMP/bk1" | tr ',' '\n' | grep -E '^[<>]|"(status|id|start_at|hold_expires_at|cancelled_at|updated_at|[a-z_]+_at)"' >> "$TMP/last.out"
  ok "$label: refresh done and verified; the tester footprint ($(q "select zz.fp_rows()") rows in $(q "select count(*) from zz.footprint() where n > 0") tables) is byte-identical" \
     $(has "refresh: done and verified" && [ "$(q "select zz.fp()")" = "$f0" ] && echo 0 || echo 1)
  ok "$label: fixture staff and coaches unchanged; no notice, outbox row or push to a tester; nothing new owned by anyone but fixture accounts; no overlap" \
     $([ "$(fixture_staff)" = "$s0" ] && [ "$(fixture_coach)" = "$c0" ] && [ "$(tester_notices)" = "$n0" ] && [ "$(new_rows_fixture_only "$t0")" = 0 ] && [ "$(q "select zz.overlaps()")" = 0 ] && echo 0 || echo 1)
}
q "select 1 from match_players limit 0" >/dev/null
JOINED_AT=$(q "select column_name from information_schema.columns where table_name = 'match_players' and column_name = 'joined_at'")
[ "$JOINED_AT" = joined_at ] || { echo "match_players has no joined_at column; adjust new_rows_fixture_only"; exit 2; }

# P1 same day (the setup's first refresh already ran): nothing to add, nothing changed
check_round "P1 same-day refresh"
ok "P1 ...and it added nothing" $(has "0 desk walk-ins added" && has "0 games posted" && echo 0 || echo 1)
# P2 seven days later: the second week is filled; the held booking's slot is not touched
advance 7; W0=$(fixture_count)
check_round "P2 refresh 7 days later"
ok "P2 ...it added walk-ins and games for the new week" $(grep -Eq "[1-9][0-9]* desk walk-ins added" "$TMP/last.out" && grep -Eq "[1-9] games posted" "$TMP/last.out" && [ "$(fixture_count)" != "$W0" ] && echo 0 || echo 1)
check_round "P3 the same day again"
ok "P3 ...and it added nothing" $(has "0 desk walk-ins added" && has "0 games posted" && echo 0 || echo 1)
advance 7
# a tester's 10-minute hold (pending, as an online-payment club records it) on the very slot this refresh will want:
# court 1 of Kousba, 13 days ahead, 20:00 = 18 + ((1 + 13) % 4)
BH=$(q "insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, price_usd, fee_usd, created_by, hold_expires_at)
        values ('$KP', '$KP1', '$T2', 'pending', 'app', $(at 13 '20:00'), $(at 13 '21:00'), 40, 0, '$T2', now() + interval '10 minutes') returning id" | head -1)
q "insert into zz.ids values ('$BH') on conflict do nothing" > "$TMP/bh.out"; echo "BH=$BH" >> "$TMP/bh.out"
check_round "P4 refresh 14 days after the start (end of the test)"
ok "P4 ...the tester's held booking on the slot it wanted is untouched (still pending, theirs) and that slot was skipped" \
   $([ "$(q "select status || '/' || player_id from bookings where id = '$BH'")" = "pending/$T2" ] && grep -Eq "[1-9][0-9]* slots skipped" "$TMP/last.out" \
      && [ "$(q "select count(*) from bookings where court_id = '$KP1' and source = 'staff' and start_at = $(at 13 '20:00') and status = 'confirmed'")" = 0 ] && echo 0 || echo 1)
ok "P4 ...upcoming walk-ins and open games exist for the next 14 days" \
   $([ "$(q "select count(distinct (b.start_at at time zone '$TZ')::date) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation = '$FX' and b.source = 'staff' and b.start_at > now() and b.status = 'confirmed'")" -ge 13 ] \
      && [ "$(q "select count(*) from matches m join clubs c on c.id = m.club_id where c.fixture_generation = '$FX' and m.start_at > now() and m.status = 'open'")" -ge 12 ] && echo 0 || echo 1)

# P5 a refresh stopped half-way: the whole transaction is rolled back, then a retry completes
advance 7
# A week on, that 10-minute hold is long past its expiry. The booking system ends stale holds lazily: any reservation,
# walk-in or block on that court does it first (expire_stale_holds, 0134), whoever makes it. That is the system's rule
# for every player, not the refresh's doing, so it is applied here before the baseline and checked on its own.
# (The closed-test clubs take no online payment, so a tester cannot hold a slot there at all.)
q "select expire_stale_holds('$KP1')" >/dev/null
ok "P4c a hold past its 10 minutes ends as 'expired' by the database's own lazy expiry (as for any player), before the next refresh" \
   $([ "$(q "select status || '/' || player_id from bookings where id = '$BH'")" = "expired/$T2" ] && echo 0 || echo 1)
F0=$(q "select zz.fp()"); W0=$(fixture_count)
"${REFRESH[@]}" "$TMP/refresh-slow.sql" > "$TMP/p5.out" 2>&1 & BG=$!
for _ in $(seq 1 40); do [ "$(q "select count(*) from pg_stat_activity where datname = '$S' and query like '%pg_sleep(4)%' and pid <> pg_backend_pid()")" = 1 ] && break; sleep 0.25; done
q "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$S' and query like '%pg_sleep(4)%' and pid <> pg_backend_pid()" >/dev/null; wait $BG 2>/dev/null
cp "$TMP/p5.out" "$TMP/last.out"
ok "P5 a refresh killed before its commit: nothing it did remains (walk-ins and games as before), tester footprint unchanged" \
   $(grep -qiE "terminat|server closed|connection" "$TMP/p5.out" && [ "$(fixture_count)" = "$W0" ] && [ "$(q "select zz.fp()")" = "$F0" ] && echo 0 || echo 1)
check_round "P5b the retry"
ok "P5b ...the retry fills the days the killed run had started" $(grep -Eq "[1-9][0-9]* desk walk-ins added" "$TMP/last.out" && echo 0 || echo 1)

# ---- concurrency ---------------------------------------------------------------------------------------------------
# The refresh's evening walk-in on court 1 of a club, 13 days ahead: 18 + ((1 + 13) % 4) = 20:00, one hour.
wait_sleeping() { for _ in $(seq 1 40); do [ "$(q "select count(*) from pg_stat_activity where datname = '$S' and query like '%pg_sleep($1)%' and state = 'active' and pid <> pg_backend_pid()")" -ge 1 ] && return 0; sleep 0.25; done; return 1; }
advance 1
"${REFRESH[@]}" "$TMP/refresh-slow.sql" > "$TMP/c1r.out" 2>&1 & BG=$!
wait_sleeping 4
# while the refresh's rows are uncommitted: a tester books the exact slot it took, another tester a free slot
( rq $T1 "$KP1" "$(at 13 '20:00')" "$(at 13 '21:00')" > "$TMP/c1a.out" 2>&1 ) & A=$!
( rq $T2 "$KP1" "$(at 13 '08:00')" "$(at 13 '09:00')" > "$TMP/c1b.out" 2>&1 ) & B=$!
sleep 1; BLOCKED=$(q "select count(*) from pg_stat_activity where datname = '$S' and wait_event_type = 'Lock'")
wait $BG $A $B; cat "$TMP/c1r.out" "$TMP/c1a.out" "$TMP/c1b.out" > "$TMP/last.out"
WALK=$(q "select count(*) from bookings where court_id = '$KP1' and source = 'staff' and status = 'confirmed' and start_at = $(at 13 '20:00')")
ok "C1 refresh first: the tester waits for its commit ($BLOCKED waiting), then is refused for the slot the refresh took with the app's normal error; the other slot is booked; no overlap" \
   $(grep -q "ct-094 refreshed" "$TMP/c1r.out" && [ "$WALK" = 1 ] && ! grep -q "^booked" "$TMP/c1a.out" && grep -qiE "slot_taken|slot_unavailable|not_available|taken" "$TMP/c1a.out" \
      && grep -q "^booked" "$TMP/c1b.out" && [ "$(q "select zz.overlaps()")" = 0 ] && echo 0 || echo 1)
C1ERR=$(grep -oE "ERROR: +[a-z_]+" "$TMP/c1a.out" | head -1)

advance 1
# tester first: their transaction holds the slot the refresh will want; the refresh waits, then skips that slot
psql -X -At -d $S -c "begin" -c "set local role authenticated" -c "set local request.jwt.claim.sub = '$T1'" \
  -c "select r->>'result' from (select reserve_quoted('$KP1', $(at 13 '20:00'), $(at 13 '21:00'), gen_random_uuid(), booking_quote('$KP1', $(at 13 '20:00'), $(at 13 '21:00'))) r) x" \
  -c "select pg_sleep(3)" -c "commit" > "$TMP/c2t.out" 2>&1 & A=$!
wait_sleeping 3
"${REFRESH[@]}" supabase/fixtures/ct-094/refresh.sql > "$TMP/c2r.out" 2>&1 & BG=$!
wait $A $BG; { echo "--- tester"; cat "$TMP/c2t.out"; echo "--- refresh"; cat "$TMP/c2r.out"; } > "$TMP/last.out"
ok "C2 tester first: the tester's booking stands, the refresh skipped that slot and finished; no overlap" \
   $(grep -q "^booked" "$TMP/c2t.out" && grep -Eq "[1-9][0-9]* slots skipped" "$TMP/c2r.out" \
      && [ "$(q "select count(*) from bookings where court_id = '$KP1' and status = 'confirmed' and start_at = $(at 13 '20:00') and player_id = '$T1'")" = 1 ] \
      && [ "$(q "select count(*) from bookings where court_id = '$KP1' and source = 'staff' and status = 'confirmed' and start_at = $(at 13 '20:00')")" = 0 ] \
      && [ "$(q "select zz.overlaps()")" = 0 ] && echo 0 || echo 1)
q "insert into zz.ids select id from bookings where player_id in ('$T1', '$T2') on conflict do nothing" >/dev/null

advance 1
CB=$(rq $T2 "$KP2" "$(at 6 '12:00')" "$(at 6 '13:00')"); CB=${CB#booked|}
MOPEN=$(q "select m.id from matches m where m.club_id = '$KP' and m.organizer_id::text like 'c0940000%' and m.status = 'open' and m.start_at > now() and not exists (select 1 from match_players p where p.match_id = m.id and p.profile_id in ('$T1', '$T2')) order by m.start_at limit 1")
OWN=$(q "select profile_id from club_staff where club_id = '$KP' and role = 'owner' limit 1")
DESK_SLOT_NAME="Walk-in Desk Race (test)"
"${REFRESH[@]}" "$TMP/refresh-slow.sql" > "$TMP/c3r.out" 2>&1 & BG=$!
wait_sleeping 4
( as $T2 "select cancel_booking('$CB', false)::text || 'cancelled'" > "$TMP/c3a.out" 2>&1 ) & A=$!
( as "$OWN" "select staff_book_req('$KP', '$KP1', $(at 13 '20:00'), $(at 13 '21:00'), '$DESK_SLOT_NAME', '+44 7700 900999', gen_random_uuid())" > "$TMP/c3b.out" 2>&1 ) & B=$!
( as $T1 "select post_match('$KP', 'padel', $(at 8 '18:00'), $(at 8 '19:30'), 2, 6, 3, 'tester game 2', null, 'open')" > "$TMP/c3c.out" 2>&1 ) & C=$!
( as $T1 "select join_match('$MOPEN')" > "$TMP/c3d.out" 2>&1 ) & D=$!
( "${REFRESH[@]}" supabase/fixtures/ct-094/refresh.sql > "$TMP/c4r.out" 2>&1 ) & E=$!
wait $BG $A $B $C $D $E; cat "$TMP"/c3?.out "$TMP/c3r.out" "$TMP/c4r.out" > "$TMP/last.out"
ok "C3a cancellation during a refresh: the tester's own cancellation applies; nothing else of theirs changes" \
   $(grep -q "cancelled" "$TMP/c3a.out" && [ "$(q "select status from bookings where id = '$CB'")" = cancelled ] && echo 0 || echo 1)
ok "C3b a desk booking of the slot the refresh is taking: exactly one of them holds it, no overlap" \
   $([ "$(q "select count(*) from bookings where court_id = '$KP1' and status = 'confirmed' and start_at = $(at 13 '20:00')")" = 1 ] && [ "$(q "select zz.overlaps()")" = 0 ] && echo 0 || echo 1)
ok "C3c a tester posts a game during a refresh: posted, untouched" $(grep -Eq "^[0-9a-f-]{36}$" "$TMP/c3c.out" && echo 0 || echo 1)
ok "C3d a tester joins a test game during a refresh: joined" $([ "$(q "select count(*) from match_players where match_id = '$MOPEN' and profile_id = '$T1'")" = 1 ] && echo 0 || echo 1)
ok "C4 a second refresh at the same time waits for the first, then adds nothing (no duplicate games or walk-ins)" \
   $(grep -q "ct-094 refreshed" "$TMP/c3r.out" && grep -q "0 desk walk-ins added" "$TMP/c4r.out" && grep -q "0 games posted" "$TMP/c4r.out" \
      && [ "$(q "select count(*) from (select m.club_id, (m.start_at at time zone '$TZ')::date from matches m join clubs c on c.id = m.club_id where c.fixture_generation = '$FX' and m.organizer_id::text like 'c0940000%' and m.status <> 'cancelled' group by 1, 2 having count(*) > 1) d")" = 0 ] && echo 0 || echo 1)
q "insert into zz.ids select id from bookings where player_id in ('$T1', '$T2') union select id from matches where organizer_id in ('$T1', '$T2') on conflict do nothing" >/dev/null
check_round "C5 a normal refresh after all the races"
ok "C6 the tester's (expired) hold from P4 is still theirs after every later refresh and race" $([ "$(q "select status || '/' || player_id from bookings where id = '$BH'")" = "expired/$T2" ] && echo 0 || echo 1)
# ---- controls: the checks above can fail -----------------------------------------------------------------------------
F0=$(q "select zz.fp()"); q "update bookings set price_usd = price_usd + 0.01 where id = '$B1'" >/dev/null
ok "K1 control: a one-cent change to one tester booking changes the footprint" $([ "$(q "select zz.fp()")" != "$F0" ] && echo 0 || echo 1)
q "update bookings set price_usd = price_usd - 0.01 where id = '$B1'" >/dev/null
# K2: the days already have walk-ins (nothing to wait on there); every upcoming test game at the six clubs is
# cancelled, so both runs want to post the same games and no test player is near post_match's ten-game limit. Without
# the lock both post; with it (C4) the second finds them and posts nothing.
# (25 Dec, CI 51834716895: cancelling Kousba's games only was not enough. Later in the day other clubs also had game days
# to fill, with test players near their limit; the second run then met the first one's per-player lock inside
# post_match at another club, waited for its commit, saw its games and posted none, so the control found no duplicate
# although nothing was wrong. With every club's games to post and every player well under the limit, the second run's
# first game always collides with the first run's, and is posted after the wait: a duplicate, as the control needs.)
cancel_kp() { q "update matches m set status = 'cancelled' from clubs c where c.id = m.club_id and c.fixture_generation = '$FX' and m.organizer_id::text like 'c0940000%' and m.start_at > now() and m.status <> 'cancelled'" >/dev/null; }
dups() { q "select count(*) from (select m.club_id, (m.start_at at time zone '$TZ')::date from matches m join clubs c on c.id = m.club_id where c.fixture_generation = '$FX' and m.organizer_id::text like 'c0940000%' and m.status <> 'cancelled' group by 1, 2 having count(*) > 1) d"; }
grep -v "pg_advisory_xact_lock(hashtextextended('matchslot:ct-094:refresh'" "$TMP/refresh-slow.sql" > "$TMP/refresh-nolock.sql"
cancel_kp
"${REFRESH[@]}" "$TMP/refresh-nolock.sql" > "$TMP/k2a.out" 2>&1 & BG=$!; wait_sleeping 4
"${REFRESH[@]}" "$TMP/refresh-nolock.sql" > "$TMP/k2b.out" 2>&1 & BG2=$!; wait $BG $BG2; DUP=$(dups)
cancel_kp
"${REFRESH[@]}" "$TMP/refresh-slow.sql" > "$TMP/k2c.out" 2>&1 & BG=$!; wait_sleeping 4
"${REFRESH[@]}" supabase/fixtures/ct-094/refresh.sql > "$TMP/k2d.out" 2>&1 & BG2=$!; wait $BG $BG2; DUP2=$(dups)
cat "$TMP"/k2?.out > "$TMP/last.out"
ok "K2 control: two refreshes at once with games to post: without the new lock they duplicate ($DUP club-days); with it, none ($DUP2)" $([ "$DUP" -gt 0 ] && [ "$DUP2" = 0 ] && echo 0 || echo 1)
echo "C1 tester-side error seen by the app: ${C1ERR:-none}"

echo "staging ct-094 preservation rehearsal: $((n - FAILS)) of $n passed"
[ "$FAILS" = 0 ]
