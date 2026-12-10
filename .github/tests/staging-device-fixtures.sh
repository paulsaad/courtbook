#!/usr/bin/env bash
# Rehearsal of the staging device-fixture step (.github/scripts/device-fixtures.sh), LOCALLY, on a scratch database
# built like staging (every migration, the seed, a staging_meta marker, Supabase's auth.uid()) and a local stand-in for
# Supabase Auth's admin API (fake-auth-admin.mjs). Never touches staging.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> FIXTURE_SRC=<Aux's 8 files as they are> FIXTURE_PATCHED=<the
#   same files with the proposed staging mode> bash .github/tests/staging-device-fixtures.sh
# Groups: I identity · F refusals, load, remove, idempotency, local rule · X cross-boundary isolation · R partial failure
# of the admin API (one call per account) and recovery · C concurrency during remove · T tokens issued before
# deletion (retire, then the wait) · M exact id/email pairs · B values without a foreign key.
set -u
cd "$(dirname "$0")/../.." || exit 2
S=courtbook_fx_staging; FAILS=0; n=0; PORT=54999
TMP=$(mktemp -d)
cleanup() { [ -n "${MOCK:-}" ] && kill "$MOCK" 2>/dev/null; rm -rf "$TMP" "/tmp/fake-auth-$PORT.mode"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1; }
trap cleanup EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1${3:+ [$3]}"; FAILS=$((FAILS+1)); sed 's/^/        | /' "$TMP/last.out" 2>/dev/null | tail -6; fi; }
q() { psql -X -At -d $S -c "$1" 2>&1; }
DBL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:5432/$S?sslmode=disable"
b64() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
KEY_OK="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"pwznauyioqykdwodwpvx","role":"service_role"}').c2ln"
KEY_OTHER="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"abcdefghijklmnopqrst","role":"service_role"}').c2ln"
KEY_ANON="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"pwznauyioqykdwodwpvx","role":"anon"}').c2ln"
API=https://pwznauyioqykdwodwpvx.supabase.co
mock() { printf '%s' "$1" > "/tmp/fake-auth-$PORT.mode"; }
# run OP PHRASE [FIXTURE_DIR] [FIXTURE_LIST]; overrides through the environment: XDB, XAPI, XKEY, XREH
run() { env DB="${XDB:-$DBL}" STAGING_SUPABASE_URL="${XAPI:-$API}" STAGING_SERVICE_ROLE_KEY="${XKEY:-$KEY_OK}" STAGING_DEVICE_PASSWORD=rehearsal-password-1 STAGING_ANON_KEY=rehearsal-anon \
          FX_REHEARSAL="${XREH-1}" FX_API_BASE="http://127.0.0.1:$PORT" FIXTURE_REF="${XREF:-}" OP="$1" AUTHORIZE="${2:-}" FIXTURE_DIR="${3:-}" FIXTURE_LIST="${4:-}" \
          ${FXPRE:-} bash ${FXS:-.github/scripts}/device-fixtures.sh 2>&1 | tee "$TMP/last.out"; }
census() { psql -X -At -d $S -c "select string_agg(format('%s.%s=%s', schemaname, relname, n), ',' order by schemaname, relname) from (
  select schemaname, relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text::int n
    from pg_stat_user_tables where schemaname in ('public', 'auth')) t"; }
# a checksum of every row of the real person, the real club and its courts and bookings (and the real person's account)
realsum() { q "select md5(concat_ws('|',
  (select string_agg(b::text, '|' order by b.id) from bookings b where b.club_id::text not like 'de0000c_-%' or b.player_id = '11111111-2222-4333-8444-555555555555'),
  (select string_agg(c::text, '|' order by c.id) from clubs c where c.id::text not like 'de0000c_-%'),
  (select string_agg(c::text, '|' order by c.id) from courts c where c.club_id::text not like 'de0000c_-%'),
  (select string_agg(p::text, '|' order by p.id) from profiles p where p.id::text not like 'de00000_-%'),
  (select string_agg(u::text, '|' order by u.id) from auth.users u where u.id::text not like 'de00000_-%')))"; }
fxdata() { q "select (select count(*) from clubs where id::text like 'de0000c_-%') || ' ' || (select count(*) from bookings where club_id::text like 'de0000c_-%') || ' ' || (select count(*) from matches where organizer_id::text like 'de00000_-%')"; }
fxacc() { q "select count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_'"; }

# ---- build: like staging; a real person with an email account, a real booking on the real club
psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null || exit 2
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
q "alter table auth.users add column email_confirmed_at timestamptz, add column created_at timestamptz default now(), add column encrypted_password text, add column banned_until timestamptz" >/dev/null
# Supabase Auth's sessions and refresh tokens, shaped as on hosted Supabase (refresh_tokens.user_id is text there)
q "create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, created_at timestamptz default now()); create table auth.refresh_tokens (id bigserial primary key, user_id varchar(255), session_id uuid references auth.sessions (id) on delete cascade, token text)" >/dev/null
q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now())" >/dev/null
for f in supabase/migrations/*.sql; do
  psql -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$TMP/b.err" || { echo "SETUP build failed at $(basename "$f"): $(grep -m1 ERROR "$TMP/b.err")"; exit 2; }
  q "insert into staging_meta.applied (name, sha) values ('$(basename "$f")', 'rehearsal')" >/dev/null
  [ "$(basename "$f" | cut -c1-4)" = 0077 ] && { psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2; }
done
q "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$\$" >/dev/null
q "insert into auth.users (id, phone, email, email_confirmed_at, created_at) values ('11111111-2222-4333-8444-555555555555', '+96170111222', 'real.person@example.test', now(), '2020-01-01')" >/dev/null
q "update profiles set name = 'Real Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) select c.club_id, c.id, '11111111-2222-4333-8444-555555555555', (((now() at time zone 'Asia/Beirut')::date + 1) + time '18:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 1) + time '19:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0 from courts c where c.club_id::text not like 'de0000c_-%' order by c.id limit 1" >/dev/null
[ "$(q "select count(*) from bookings")" = 1 ] || { echo "SETUP: the real booking was not created"; exit 2; }
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null   # S1 done (the precondition)
# Round 3 (10 Dec night): a fuller real world, so that "no real row changes" covers every kind of real data the
# fixtures sit next to: a second real person, a staff relationship, a real game with its players and chat, a report,
# a payment on the real booking, a notification and a live session of the real person.
RP2=22222222-3333-4444-8555-666666666666; RG=77777777-8888-4999-8aaa-bbbbbbbbbbbb
q "insert into auth.users (id, phone, email, email_confirmed_at, created_at) values ('$RP2', '+96170333444', 'second.person@example.test', now(), '2021-01-01');
   update profiles set name = 'Second Real', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$RP2';
   insert into club_staff (club_id, profile_id) select id, '$RP2' from clubs where id::text not like 'de0000c_-%' order by name limit 1;
   insert into matches (id, sport, organizer_id, start_at, players_needed, club_id) select '$RG', 'padel', '11111111-2222-4333-8444-555555555555', now() + interval '2 days', 3, id from clubs where id::text not like 'de0000c_-%' order by name limit 1;
   insert into match_players (match_id, profile_id) values ('$RG', '$RP2');
   insert into match_messages (match_id, profile_id, body) values ('$RG', '$RP2', 'a real message between real players');
   insert into reports (reporter_id, target_kind, profile_id, target_key, reason) values ('11111111-2222-4333-8444-555555555555', 'player', '$RP2', '$RP2', 'other');
   insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status)
     select id, player_id, club_id, 'simulated', price_usd, 0, price_usd, 'paid' from bookings where player_id = '11111111-2222-4333-8444-555555555555' limit 1" > "$TMP/realworld.out" 2>&1
grep -q ERROR "$TMP/realworld.out" && { echo "SETUP: the fuller real world could not be made: $(grep -m1 ERROR "$TMP/realworld.out")"; exit 2; }
for t in club_staff matches match_players match_messages reports payments notifications; do
  [ "$(q "select count(*) from $t where (to_jsonb($t)::text) !~ 'de0[0-9a-f]{5}-0000-4000-8000-'")" -ge 1 ] || { echo "SETUP: no real row in $t"; exit 2; }
done
# Real rows, by content: snapshot every row of every table (public and auth) that is not a fixture row by id, then
# require each of them to be present again byte for byte (as JSON) after an operation. Rows that appear are judged by
# the row counts (census) and the fixture closure; a real row changed or removed always shows up here.
q "create table staging_meta.real_snapshot (tbl text, row_text text);
   create or replace function staging_meta.snap() returns void language plpgsql as \$\$
   declare t record;
   begin
     truncate staging_meta.real_snapshot;
     for t in select schemaname, relname from pg_stat_user_tables where schemaname in ('public', 'auth') order by 1, 2 loop
       execute format('insert into staging_meta.real_snapshot select %L, to_jsonb(r)::text from %I.%I r where to_jsonb(r)::text !~ ''de0[0-9a-f]{5}-0000-4000-8000-''', t.schemaname || '.' || t.relname, t.schemaname, t.relname);
     end loop;
   end \$\$;
   create or replace function staging_meta.real_missing() returns text language plpgsql as \$\$
   declare t record; n bigint; acc text := '';
   begin
     for t in select distinct tbl from staging_meta.real_snapshot order by 1 loop
       execute format('select count(*) from staging_meta.real_snapshot s where s.tbl = %L and not exists (select 1 from %s r where to_jsonb(r)::text = s.row_text)', t.tbl, t.tbl) into n;
       if n > 0 then acc := acc || t.tbl || ' ' || n || ' changed or gone; '; end if;
     end loop;
     return coalesce(nullif(acc, ''), 'none');
   end \$\$" >/dev/null
realsnap() { q "select staging_meta.snap()" >/dev/null; }
REAL0=$(realsum); CENSUS0=$(census)
node .github/tests/fake-auth-admin.mjs $PORT "$DBL" "$KEY_OK" & MOCK=$!; sleep 1; mock ""

for f in 00-common verify booking cancellation account-switching game-creation join-requests chat notifications matchmaking; do sha256sum "$FIXTURE_PATCHED/$f.sql" | sed "s#  .*/#  #"; done > "$TMP/patched.sha256"
for f in 00-common verify booking cancellation account-switching game-creation join-requests chat notifications matchmaking; do sha256sum "$FIXTURE_SRC/$f.sql" | sed "s#  .*/#  #"; done > "$TMP/orig.sha256"
L="load device fixtures on staging"; R="remove device fixtures on staging"; RT="retire device fixture accounts on staging"
# the clock is not moved in a rehearsal: 'the token wait has passed' is made true by moving the recorded retire time
# 66 minutes back (the wait is 3600 s + 300 s)
backdate() { q "update auth.users set banned_until = banned_until - interval '66 minutes' where id::text like 'de00000_-%' and banned_until > now() + interval '99 years'" >/dev/null; }
rm_() { run retire "$RT" > "$TMP/retire.out" 2>&1; backdate; run remove "$R"; }   # retire, the wait, remove
same() {   # on a difference, the tables whose row count changed are added to the shown output
  local c; c=$(census)
  [ "$c" = "$CENSUS0" ] || diff <(tr ',' '\n' <<<"$CENSUS0") <(tr ',' '\n' <<<"$c") | grep '^[<>]' >> "$TMP/last.out"
  [ "$c" = "$CENSUS0" ] && [ "$(realsum)" = "$REAL0" ]; }

# ---- I: the exact staging project, positively
out=$(XAPI=https://abcdefghijklmnopqrst.supabase.co run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "I1 the API address of another project is refused; nothing changed" "$(echo "$out" | grep -q "API address is not" && same; echo $?)"
out=$(XAPI=https://lgujfbwunokobjxlvpuf.supabase.co run check); ok "I2 the live project anywhere is refused" "$(echo "$out" | grep -q "LIVE project"; echo $?)"
out=$(XKEY=$KEY_OTHER run check); ok "I3 a service key of another project is refused" "$(echo "$out" | grep -q "not the staging project's service key"; echo $?)"
out=$(XKEY=$KEY_ANON run check); ok "I4 an anon key in place of the service key is refused" "$(echo "$out" | grep -q "not the staging project's service key"; echo $?)"
out=$(XREH='' XDB="postgresql://postgres.abcdefghijklmnopqrst:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" run check); ok "I5 a database address of another project is refused before connecting" "$(echo "$out" | grep -q "database address is not the staging project"; echo $?)"
out=$(XDB="postgresql://postgres.abcdefghijklmnopqrst:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" run check); ok "I6 the rehearsal switch does not relax a non-local database address" "$(echo "$out" | grep -q "database address is not the staging project"; echo $?)"
mock other-project; out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); mock ""; ok "I7 the database and the API are different projects: refused; nothing changed" "$(echo "$out" | grep -q "not the same project" && same; echo $?)"
mock refuse-key; out=$(run check); mock ""; ok "I8 the API refuses the key: refused" "$(echo "$out" | grep -q "refused by the staging API"; echo $?)"
out=$(run check); ok "I9 check: identity verified (database, API, key, same project), read only" "$(echo "$out" | grep -q "verified, and the same project" && same; echo $?)"

# ---- F: refusals, load, remove, idempotency
out=$(run load "" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F1 load without the phrase is refused; nothing changed" "$(echo "$out" | grep -q "needs authorize" && same; echo $?)"
out=$(run load "$R" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F2 load with the remove phrase is refused" "$(echo "$out" | grep -q "needs authorize"; echo $?)"
: > "$TMP/empty.sha256"
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/empty.sha256"); ok "F3 an empty reviewed list: load is refused" "$(echo "$out" | grep -q "no reviewed fixture files" && same; echo $?)"
# the committed list (successor of #378, 9 Dec): Aux's reviewed commit and exactly its files' hashes
COMMITTED=.github/scripts/device-fixtures/files.sha256; REVIEWED_REF=$(awk '$1 == "#" && $2 == "ref" { print $3 }' $COMMITTED)
ok "F3b the committed list names one fixture commit, and lists exactly the 10 staging files with their sha256" "$([ ${#REVIEWED_REF} = 40 ] && diff <(grep -vE '^#' $COMMITTED | sort -k2) <(sort -k2 "$TMP/patched.sha256") >/dev/null; echo $?)"
out=$(XREF=99cf09e3bc8b1d6c3f0e6b1e2d0c4a5b6c7d8e9f run load "$L" "" ""); ok "F3c evidence that is not the reviewed commit is refused before any file is read; nothing changed" "$(echo "$out" | grep -q "is not the reviewed fixture commit" && same; echo $?)"
out=$(XREF=2df7be08 run load "$L" "" ""); ok "F3d evidence that is not a full commit sha is refused; nothing changed" "$(echo "$out" | grep -q "full native commit sha" && same; echo $?)"
q "alter table staging_meta.applied rename to applied_x" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F4 a database without the staging marker is refused" "$(echo "$out" | grep -q "no staging marker"; echo $?)"
q "alter table staging_meta.applied_x rename to applied" >/dev/null
q "update staging_meta.applied set name = 'x' || name where name like '0135%'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F5 0135 not applied: refused before any account is made; nothing changed" "$(echo "$out" | grep -q "0135 is not applied" && same; echo $?)"
q "update staging_meta.applied set name = substr(name, 2) where name like 'x0135%'" >/dev/null
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F6 the legacy doors open: refused (S1 first); nothing changed" "$(echo "$out" | grep -q "doors are open" && [ "$(fxacc)" = 0 ]; echo $?)"
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null
q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F7 push delivery on: refused" "$(echo "$out" | grep -q "push delivery is not off" && [ "$(fxacc)" = 0 ]; echo $?)"
q "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null
out=$(run load "$L" "$FIXTURE_SRC" "$TMP/patched.sha256"); ok "F8 a file that is not the reviewed one (sha256) is refused before anything runs" "$(echo "$out" | grep -q "is not the reviewed file" && same; echo $?)"
q "insert into auth.users (id, phone) values ('22222222-2222-4333-8444-555555555555', '+96171990002')" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F9 a real account on a fixture phone: refused before any account is made" "$(echo "$out" | grep -q "fixture phone" && [ "$(fxacc)" = 0 ]; echo $?)"
q "update auth.users set phone = null, email = 'DEVICE.bravo@courtbook.test' where id = '22222222-2222-4333-8444-555555555555'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F10 a real account on a fixture email: refused before any account is made" "$(echo "$out" | grep -q "fixture email" && [ "$(fxacc)" = 0 ]; echo $?)"
q "delete from auth.users where id = '22222222-2222-4333-8444-555555555555'" >/dev/null
same; ok "F11 after the refusals: every table exactly as at the start" $?
out=$(run load "$L" "$FIXTURE_SRC" "$TMP/orig.sha256"); ok "F12 Aux's CURRENT files (local-only guard) are refused by their own guard: no fixture data written" "$(echo "$out" | grep -q "rolled back: no fixture data" && [ "$(fxdata)" = "0 0 0" ]; echo $?)"
out=$(rm_); ok "F13 ...and remove deletes the five accounts made before that refusal: every table as at the start" "$(echo "$out" | grep -q "remove: done" && same; echo $?)"
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); A=$(fxdata)
ok "F14 load: five staging email accounts (confirmed, no phone, no admin role), Aux's verify, 2 clubs" "$(echo "$out" | grep -q "load: done" && [ "$(fxacc)" = 5 ] && [ "$(echo "$A" | cut -d' ' -f1)" = 2 ] \
  && [ "$(q "select count(*) from auth.users where id::text like 'de00000_-%' and email like 'device.%@courtbook.test' and email_confirmed_at is not null and phone is null")" = 5 ] \
  && [ "$(q "select count(*) from profiles where id::text like 'de00000_-%' and 'admin' = any (roles)")" = 0 ]; echo $?)"
[ "$(realsum)" = "$REAL0" ]; ok "F15 the real person, club, courts and booking are unchanged" $?
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F16 load again: idempotent (one fresh copy, same counts, accounts kept)" "$(echo "$out" | grep -q "load: done" && [ "$(fxdata)" = "$A" ] && [ "$(fxacc)" = 5 ]; echo $?)"
C1=$(census); out=$(run check); ok "F17 check is read only and reports no link to a real row" "$(echo "$out" | grep -q "links to real rows: none" && [ "$(census)" = "$C1" ]; echo $?)"
out=$(run remove "$L"); ok "F18 remove with the load phrase is refused" "$(echo "$out" | grep -q "needs authorize" && [ "$(census)" = "$C1" ]; echo $?)"

# ---- X: cross-boundary isolation (fixtures loaded). Each link is planted, remove AND load must refuse and change
#      nothing (every table's row count and the real rows), then the link is taken away again.
RP=11111111-2222-4333-8444-555555555555; FA=de00000a-0000-4000-8000-0000000000da
FC=$(q "select id from courts where club_id::text like 'de0000c1-%' order by id limit 1"); RC=$(q "select id from courts where club_id::text not like 'de0000c_-%' order by id limit 1")
PE0=$(q "select coalesce(max(id), 0) from push_events")   # planting real-side rows makes the app write its own side rows
FG=$(q "select id from matches where organizer_id::text like 'de00000_-%' order by id limit 1"); FB=$(q "select id from bookings where club_id::text like 'de0000c_-%' order by id limit 1")
cross() {   # name, plant SQL, unplant SQL, expected table in the refusal
  q "$2" > "$TMP/plant.out"; grep -q ERROR "$TMP/plant.out" && { echo "FAIL  $1 (setup: $(head -1 "$TMP/plant.out"))"; n=$((n+1)); FAILS=$((FAILS+1)); return; }
  local c r1 r2; c=$(census); r1=$(realsum)
  out=$(rm_); local a=$?; r2=$(echo "$out" | grep -c "refusing (before): fixture rows are linked to real rows.*$4")
  out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); local r3; r3=$(echo "$out" | grep -c "refusing (before).*$4")
  ok "$1" "$( [ "$r2" -ge 1 ] && [ "$r3" -ge 1 ] && [ "$(census)" = "$c" ] && [ "$(realsum)" = "$r1" ]; echo $?)"; : "$a"
  q "$3" >/dev/null
}
cross "X1 a real player's booking on a fixture court" \
  "insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) select 'aaaaaaaa-0000-4000-8000-000000000001', club_id, id, '$RP', (((now() at time zone 'Asia/Beirut')::date + 3) + time '19:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 3) + time '20:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0 from courts where id = '$FC'" \
  "delete from bookings where id = 'aaaaaaaa-0000-4000-8000-000000000001'" "bookings"
cross "X2 a fixture account's booking on a real court" \
  "insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) select 'aaaaaaaa-0000-4000-8000-000000000002', club_id, id, '$FA', (((now() at time zone 'Asia/Beirut')::date + 4) + time '19:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 4) + time '20:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0 from courts where id = '$RC'" \
  "delete from bookings where id = 'aaaaaaaa-0000-4000-8000-000000000002'" "bookings"
cross "X3 a real player's favourite of a fixture club" \
  "insert into club_favourites (profile_id, club_id) values ('$RP', 'de0000c1-0000-4000-8000-0000000000c1')" "delete from club_favourites where profile_id = '$RP'" "club_favourites"
cross "X4 a real player in a fixture game" \
  "insert into match_players (match_id, profile_id) values ('$FG', '$RP')" "delete from match_players where profile_id = '$RP'" "match_players"
cross "X5 a block between a real player and a fixture account" \
  "insert into player_blocks (blocker_id, blocked_id) values ('$RP', '$FA')" "delete from player_blocks where blocker_id = '$RP'" "player_blocks"
cross "X6 a real player's notification caused by a fixture account" \
  "insert into notifications (profile_id, actor_id, kind, body) values ('$RP', '$FA', 'join_request', 'x')" "delete from notifications where profile_id = '$RP' and actor_id = '$FA'" "notifications"
cross "X7 a real admin's action on a fixture booking, held by value (no foreign key)" \
  "insert into admin_support_access (admin_id, booking_id, action) values ('$RP', '$FB', 'desk_booking')" "delete from admin_support_access where admin_id = '$RP'" "admin_support_access"
cross "X8 a real account as staff of a fixture club" \
  "insert into club_staff (club_id, profile_id) values ('de0000c1-0000-4000-8000-0000000000c1', '$RP')" "delete from club_staff where profile_id = '$RP'" "club_staff"
cross "X12 a real player's report of a fixture account (reports, by foreign key)" \
  "insert into reports (id, reporter_id, target_kind, profile_id, target_key, reason) values ('aaaaaaaa-0000-4000-8000-000000000012', '$RP', 'player', '$FA', '$FA', 'other')" "delete from reports where id = 'aaaaaaaa-0000-4000-8000-000000000012'" "reports"
cross "X13 a real player's message in a fixture game's chat" \
  "insert into match_players (match_id, profile_id) values ('$FG', '$RP'); insert into match_messages (match_id, profile_id, body) values ('$FG', '$RP', 'hello from a real player')" "delete from match_messages where profile_id = '$RP'; delete from match_players where profile_id = '$RP'; delete from notifications where actor_id = '$RP'" "match_"
# take away what the plants' own triggers wrote on the real side (confirmations of the planted bookings, push marks
# naming only real rows); marks naming fixtures stay, for remove to take
q "delete from booking_confirmations where booking_id in ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002')" >/dev/null
q "delete from push_events where id > $PE0 and coalesce(profile_id::text, '') not like 'de00000_-%' and coalesce(match_id::text, '') not in (select id::text from matches where organizer_id::text like 'de00000_-%')" >/dev/null
# the load itself may not link a fixture to a real row, nor change a real row (tampered copies, listed as reviewed)
mkdir -p "$TMP/t1" "$TMP/t2"; cp "$FIXTURE_PATCHED"/*.sql "$TMP/t1/"; cp "$FIXTURE_PATCHED"/*.sql "$TMP/t2/"
echo "insert into match_players (match_id, profile_id) select id, '$RP' from matches where organizer_id::text like 'de00000_-%' order by id limit 1;" >> "$TMP/t1/chat.sql"
echo "update profiles set name = 'Changed' where id = '$RP';" >> "$TMP/t2/chat.sql"
for t in t1 t2; do for f in 00-common verify booking cancellation account-switching game-creation join-requests chat notifications matchmaking; do sha256sum "$TMP/$t/$f.sql" | sed "s#  .*/#  #"; done > "$TMP/$t.sha256"; done
c=$(census); out=$(run load "$L" "$TMP/t1" "$TMP/t1.sha256"); ok "X9 a load that would link a fixture game to a real player is rolled back" "$(echo "$out" | grep -q "refusing (after loading).*match_players" && [ "$(census)" = "$c" ] && [ "$(realsum)" = "$REAL0" ]; echo $?)"
c=$(census); out=$(run load "$L" "$TMP/t2" "$TMP/t2.sha256"); ok "X10 a load that would change a real row is rolled back" "$(echo "$out" | grep -q "real rows changed in profiles" && [ "$(census)" = "$c" ] && [ "$(realsum)" = "$REAL0" ]; echo $?)"
out=$(run check); ok "X11 after the links are taken away: check reports none" "$(echo "$out" | grep -q "links to real rows: none"; echo $?)"

# ---- remove, and the local rule
out=$(rm_); ok "F19 remove: fixture data and the five accounts gone; every table's row count and the real rows exactly as at the start" "$(echo "$out" | grep -q "remove: done" && same && [ "$(fxacc)" = 0 ]; echo $?)"
out=$(rm_); ok "F20 remove again: harmless" "$(echo "$out" | grep -q "remove: done" && same; echo $?)"
# ---- R: partial failure and recovery. The admin API is one call per account, separate from the database transaction,
#      so the whole operation is not all-or-nothing. Every part-way state must be visible (check), must never touch a
#      real row, and must be finished by running the same action again or cleaned by remove.
st() { run check | sed -n 's/^fixture state: //p'; }
ld() { run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"; }
mock "fail:POST:2"; out=$(ld); mock ""
ok "R1 load, the API down after 2 of 5 new accounts: fails and says so; 2 accounts, no fixture data, real rows unchanged" "$(echo "$out" | grep -q "Some fixture accounts were already changed" && [ "$(fxacc)" = 2 ] && [ "$(fxdata)" = "0 0 0" ] && [ "$(realsum)" = "$REAL0" ]; echo $?)"
s1=$(st); ok "R2 check shows the part-way state and what to do" "$(echo "$s1" | grep -q "PART WAY: 2 of 5 fixture accounts, 0 of 2 fixture clubs.*device_fixtures_remove"; echo $?)"
out=$(ld); ok "R3 load again finishes it: 5 accounts, fixture data, state loaded" "$(echo "$out" | grep -q "load: done" && [ "$(fxacc)" = 5 ] && [ "$(st)" = loaded ]; echo $?)"
mock "fail:PUT:0"; out=$(ld); mock ""
ok "R4 a reload whose password update fails: nothing of the earlier copy is lost (still loaded), real rows unchanged" "$(echo "$out" | grep -q "update failed" && [ "$(st)" = loaded ] && [ "$(realsum)" = "$REAL0" ]; echo $?)"
out=$(rm_); ok "R5 remove deletes the data and the five accounts in ONE transaction (no admin API call): every table exactly as at the start" "$(echo "$out" | grep -q "remove: done" && same && [ "$(st)" = none ]; echo $?)"
mock "lost:POST:1"; out=$(ld); mock ""
ok "R6 load where 4 of 5 create answers are lost after Supabase made them: finished in one run (each account confirmed from the database)" "$(echo "$out" | grep -q "load: done" && [ "$(echo "$out" | grep -c "answer was lost")" = 4 ] && [ "$(st)" = loaded ]; echo $?)"
mock "fail:DELETE:0"; out=$(rm_); mock ""
ok "R7 remove with the admin API refusing every delete: unaffected (it deletes in the database); every table as at the start" "$(echo "$out" | grep -q "remove: done" && same; echo $?)"
mock "fail:POST:3"; out=$(ld); mock ""
out=$(rm_); ok "R8 accounts left by a failed load are removed by remove alone (no load first): every table as at the start" "$(echo "$out" | grep -q "remove: done" && same && [ "$(st)" = none ]; echo $?)"
out=$(rm_); ok "R9 remove with nothing to remove: harmless, nothing changed" "$(echo "$out" | grep -q "remove: done" && same; echo $?)"

# ---- C: concurrency. The remove transaction is held open just before its commit (rehearsal hook); other sessions try
#      to write meanwhile. Every public table is locked against writers from the start of the transaction, and the
#      accounts are deleted inside it: a write that would link a real row to a fixture account waits, then fails its
#      foreign key; an unrelated real write waits, then succeeds. Nothing real is lost or linked.
RP=11111111-2222-4333-8444-555555555555; FA=de00000a-0000-4000-8000-0000000000da
out=$(ld); [ "$(st)" = loaded ] || echo "SETUP: load before C failed"
run retire "$RT" >/dev/null 2>&1; backdate
( FX_PAUSE_SECONDS=6 run remove "$R" > "$TMP/c-remove.out" 2>&1 ) & RMPID=$!
sleep 3
( psql -X -q -d $S -c "insert into player_blocks (blocker_id, blocked_id) values ('$RP', '$FA')" > "$TMP/c1.out" 2>&1; echo "rc=$?" >> "$TMP/c1.out" ) & C1=$!
( psql -X -q -d $S -c "insert into player_blocks (blocker_id, blocked_id) values ('$FA', '$RP')" > "$TMP/c3.out" 2>&1; echo "rc=$?" >> "$TMP/c3.out" ) & C3=$!
( psql -X -q -d $S -c "update profiles set name = 'Real Person (renamed meanwhile)' where id = '$RP'" > "$TMP/c2.out" 2>&1; echo "rc=$?" >> "$TMP/c2.out" ) & C2=$!
sleep 1
waiting=$(q "select count(*) from pg_stat_activity where datname = '$S' and wait_event_type = 'Lock'")
wait $RMPID $C1 $C2 $C3
cp "$TMP/c-remove.out" "$TMP/last.out"
ok "C1 while remove is in progress, the other writes wait for it (3 sessions waiting on its locks)" "$( [ "$waiting" -ge 3 ]; echo $?)"
ok "C2 remove completes: no fixture row, no fixture account" "$(grep -q "remove: done" "$TMP/c-remove.out" && [ "$(st)" = none ] && [ "$(fxacc)" = 0 ]; echo $?)"
cp "$TMP/c1.out" "$TMP/last.out"
ok "C3 a real player's block of a fixture account, sent meanwhile: refused by its foreign key after the commit; nothing stored" "$(grep -q "violates foreign key constraint" "$TMP/c1.out" && [ "$(q "select count(*) from player_blocks")" = 0 ]; echo $?)"
cp "$TMP/c3.out" "$TMP/last.out"
ok "C4 a write by the fixture account itself, sent meanwhile: refused the same way" "$(grep -q "violates foreign key constraint" "$TMP/c3.out"; echo $?)"
cp "$TMP/c2.out" "$TMP/last.out"
ok "C5 an unrelated real write, sent meanwhile: waited, then kept (not lost)" "$(grep -q "rc=0" "$TMP/c2.out" && [ "$(q "select name from profiles where id = '$RP'")" = "Real Person (renamed meanwhile)" ]; echo $?)"
q "update profiles set name = 'Real Person' where id = '$RP'" >/dev/null
same; ok "C6 afterwards every table's row count and the real rows are exactly as at the start" $?

# ---- T: tokens issued before deletion (Paul's review). An access token stays valid until it expires, even after
#      the account is banned or deleted. Remove therefore needs 'retire' first (ban, sessions and refresh tokens
#      deleted, time recorded) and then the longest token life to pass, so no fixture token is valid when it runs.
out=$(ld); [ "$(st)" = loaded ] || echo "SETUP: load before T failed"
q "insert into auth.sessions (user_id) values ('de00000a-0000-4000-8000-0000000000da'), ('de00000b-0000-4000-8000-0000000000db'), ('$RP')" >/dev/null
q "insert into auth.refresh_tokens (user_id, session_id, token) select user_id::text, id, 't' from auth.sessions" >/dev/null
CT=$(census)
out=$(run retire ""); ok "T1 retire without its phrase is refused" "$(echo "$out" | grep -q "needs authorize" && [ "$(census)" = "$CT" ]; echo $?)"
out=$(run remove "$R"); ok "T2 remove before retire is refused; nothing changed" "$(echo "$out" | grep -q "retire the fixture accounts first" && [ "$(census)" = "$CT" ]; echo $?)"
mock "expires:7200"; out=$(run retire "$RT"); mock ""
ok "T3 staging tokens living 7200 s (longer than the wait allows): retire refused; no account banned" "$(echo "$out" | grep -q "longer than the 3600 s" && [ "$(q "select count(*) from auth.users where banned_until is not null")" = 0 ]; echo $?)"
q "delete from auth.sessions where id not in (select session_id from auth.refresh_tokens)" >/dev/null   # the sign-in T3 made
out=$(run retire "$RT")
ok "T4 retire: the 5 accounts banned, their sessions and refresh tokens gone, the real person's session kept" "$(echo "$out" | grep -q "retire: done" \
  && [ "$(q "select count(*) from auth.users where id::text like 'de00000_-%' and banned_until > now() + interval '99 years'")" = 5 ] \
  && [ "$(q "select count(*) from auth.sessions where user_id::text like 'de00000_-%'")" = 0 ] && [ "$(q "select count(*) from auth.refresh_tokens where user_id like 'de00000_-%'")" = 0 ] \
  && [ "$(q "select count(*) from auth.sessions where user_id = '$RP'")" = 1 ] && [ "$(q "select count(*) from auth.refresh_tokens where user_id = '$RP'")" = 1 ]; echo $?)"
b1=$(q "select max(banned_until) from auth.users where id::text like 'de00000_-%'"); sleep 1; run retire "$RT" >/dev/null 2>&1
ok "T5 retire again keeps the earlier time (the wait is never shortened)" "$( [ "$(q "select max(banned_until) from auth.users where id::text like 'de00000_-%'")" = "$b1" ]; echo $?)"
C5=$(census); out=$(run remove "$R"); ok "T6 remove right after retire: refused with the minutes left; nothing changed" "$(echo "$out" | grep -q "remove is possible in 6[0-5] minutes" && [ "$(census)" = "$C5" ]; echo $?)"
backdate; q "insert into auth.sessions (user_id) values ('de00000c-0000-4000-8000-0000000000dc')" >/dev/null
out=$(run remove "$R"); ok "T7 a fixture session appearing after retire: remove refused" "$(echo "$out" | grep -q "has a session again"; echo $?)"
# Review 10 Dec (BLOCKER): the account was retired and its wait had ALREADY passed (backdate above) when the session
# appeared. Retiring again deletes the session; the access token issued with it may still be valid, so the full wait
# must start again for that account, and remove must be refused right after.
fxs() { q "select count(*) from auth.sessions where user_id::text like 'de00000_-%'"; }
fxr() { q "select count(*) from auth.refresh_tokens where user_id like 'de00000_-%'"; }
waited() { q "select count(*) from auth.users where id::text like 'de00000_-%' and banned_until - interval '100 years' + interval '3900 seconds' <= now()"; }
[ "$(waited)" = 5 ] || echo "SETUP: T7b expects every fixture account's wait to have passed"
out=$(run retire "$RT")
ok "T7b retire again: that account's wait starts again now (said so); its session and tokens deleted" "$(echo "$out" | grep -q "restarted: 1 already-retired fixture account" && [ "$(fxs)" = 0 ] && [ "$(fxr)" = 0 ] \
  && [ "$(q "select count(*) from auth.users where id = 'de00000c-0000-4000-8000-0000000000dc' and banned_until - interval '100 years' > now() - interval '1 minute'")" = 1 ]; echo $?)"
ok "T7c ...only that account: the other four keep their earlier, elapsed time" "$( [ "$(waited)" = 4 ]; echo $?)"
C7=$(census); out=$(run remove "$R")
ok "T7d remove immediately after: refused with the full wait left (6x minutes); nothing changed" "$(echo "$out" | grep -q "remove is possible in 6[0-5] minutes" && [ "$(census)" = "$C7" ]; echo $?)"
# the same with a refresh token alone (no session row), on another account, after the wait has passed again
backdate; q "insert into auth.refresh_tokens (user_id, session_id, token) values ('de00000d-0000-4000-8000-0000000000dd', null, 'late')" >/dev/null
out=$(run remove "$R"); ok "T7e a refresh token alone appearing after the wait: remove refused" "$(echo "$out" | grep -q "refresh token again"; echo $?)"
out=$(run retire "$RT"); C7=$(census)
ok "T7f retire again: that account's wait restarts, the token is gone" "$(echo "$out" | grep -q "restarted: 1 already-retired fixture account" && [ "$(fxr)" = 0 ] && [ "$(waited)" = 4 ]; echo $?)"
out=$(run remove "$R"); ok "T7g remove immediately after: refused with the full wait left; nothing changed" "$(echo "$out" | grep -q "remove is possible in 6[0-5] minutes" && [ "$(census)" = "$C7" ]; echo $?)"
b2=$(q "select max(banned_until) from auth.users where id::text like 'de00000_-%'"); sleep 1; out=$(run retire "$RT")
ok "T7h retire again with nothing new: no restart, the time kept (never lengthened or shortened without cause)" "$(! echo "$out" | grep -q "restarted:" && [ "$(q "select max(banned_until) from auth.users where id::text like 'de00000_-%'")" = "$b2" ]; echo $?)"
out=$(ld); ok "T8 load after retire lifts the ban: 5 accounts usable, loaded" "$(echo "$out" | grep -q "load: done" && [ "$(q "select count(*) from auth.users where id::text like 'de00000_-%' and banned_until is null")" = 5 ] && [ "$(st)" = loaded ]; echo $?)"
out=$(rm_); ok "T9 retire, the wait, remove: done; the real person's session untouched" "$(echo "$out" | grep -q "remove: done" && [ "$(q "select count(*) from auth.sessions where user_id = '$RP'")" = 1 ]; echo $?)"
# ---- W (review 10 Dec): sign-ins and refreshes that START WHILE retire or remove is running. Supabase Auth creates a
#      session with an insert into auth.sessions (foreign key to auth.users), a refresh token with a key to its session.
#      Retire and remove hold the fixture account rows from the guard on, so such an insert waits for them. Each run is
#      paused right after its guard (rehearsal only), and the other session is proven WAITING on a lock before it ends.
lockwait() { for i in $(seq 1 100); do [ "$(q "select count(*) from pg_stat_activity where datname = '$S' and wait_event_type = 'Lock' and query like 'insert into auth.%'")" -ge 1 ] && return 0; sleep 0.1; done; return 1; }
paused() { for i in $(seq 1 100); do [ "$(q "select count(*) from pg_stat_activity where datname = '$S' and query like 'select pg_sleep(%'")" -ge 1 ] && return 0; sleep 0.1; done; return 1; }
FB=de00000b-0000-4000-8000-0000000000db
out=$(ld); run retire "$RT" >/dev/null 2>&1; backdate; [ "$(waited)" = 5 ] || echo "SETUP: W expects every wait elapsed"
# W1-W4: a sign-in for an already-retired account starts while retire runs
( FX_PAUSE_AFTER_GUARD=3 run retire "$RT" > "$TMP/w-retire.out" 2>&1 ) & WP=$!
paused; ( psql -X -q -d $S -c "insert into auth.sessions (user_id) values ('$FA')" > "$TMP/w1.out" 2>&1; echo "rc=$?" >> "$TMP/w1.out" ) & W1P=$!
lockwait; w1=$?; wait $WP $W1P
ok "W1 a sign-in that starts while retire runs waits for it (lock), then lands AFTER the retire time" "$( [ $w1 = 0 ] && grep -q "retire: done" "$TMP/w-retire.out" && grep -q "rc=0" "$TMP/w1.out" && [ "$(fxs)" = 1 ]; echo $?)"
C8=$(census); out=$(run remove "$R"); ok "W2 remove refuses (a session again), nothing changed" "$(echo "$out" | grep -q "has a session again" && [ "$(census)" = "$C8" ]; echo $?)"
out=$(run retire "$RT"); ok "W3 retire again: that account's wait restarts" "$(echo "$out" | grep -q "restarted: 1 already-retired fixture account" && [ "$(fxs)" = 0 ]; echo $?)"
C9=$(census); out=$(run remove "$R"); ok "W4 remove immediately after: refused with the full wait left; nothing changed" "$(echo "$out" | grep -q "remove is possible in 6[0-5] minutes" && [ "$(census)" = "$C9" ]; echo $?)"
# W5-W6: a sign-in starts while remove runs (all waits elapsed, nothing pending)
backdate; [ "$(waited)" = 5 ] || echo "SETUP: W5 expects every wait elapsed"
( FX_PAUSE_AFTER_GUARD=3 run remove "$R" > "$TMP/w-remove.out" 2>&1 ) & WP=$!
paused; ( psql -X -q -d $S -c "insert into auth.sessions (user_id) values ('$FB')" > "$TMP/w5.out" 2>&1; echo "rc=$?" >> "$TMP/w5.out" ) & W5P=$!
lockwait; w5=$?; wait $WP $W5P
ok "W5 a sign-in that starts while remove runs waits for it (lock), then fails: the account is gone (foreign key)" "$( [ $w5 = 0 ] && grep -q "remove: done" "$TMP/w-remove.out" && grep -q "violates foreign key" "$TMP/w5.out" && grep -q "rc=1" "$TMP/w5.out"; echo $?)"
ok "W6 ...so no session, refresh token or account of a fixture survives remove" "$( [ "$(fxs)" = 0 ] && [ "$(fxr)" = 0 ] && [ "$(fxacc)" = 0 ] && [ "$(st)" = none ]; echo $?)"
# W7: a refresh token with no session (no key to anything) appearing inside remove: remove rolls back whole
out=$(ld); run retire "$RT" >/dev/null 2>&1; backdate
( FX_PAUSE_AFTER_GUARD=3 run remove "$R" > "$TMP/w-remove2.out" 2>&1 ) & WP=$!
paused; q "insert into auth.refresh_tokens (user_id, session_id, token) values ('$FB', null, 'inflight')" >/dev/null; wait $WP
ok "W7 a refresh token with no session appearing during remove: remove rolls back (fail closed); accounts and data still there" "$(grep -q "refresh token exists at the end of remove" "$TMP/w-remove2.out" && [ "$(fxacc)" = 5 ] && [ "$(st)" = loaded ]; echo $?)"
q "delete from auth.refresh_tokens where user_id like 'de00000_-%'" >/dev/null; run retire "$RT" >/dev/null 2>&1; backdate; out=$(run remove "$R")
ok "W8 then retire, the wait, remove: done" "$(echo "$out" | grep -q "remove: done" && [ "$(fxacc)" = 0 ]; echo $?)"
q "delete from auth.refresh_tokens; delete from auth.sessions" >/dev/null
same; ok "T10 every table exactly as at the start" $?

# ---- M: each fixture id with exactly its assigned email (Paul's review), not another fixture's email, not empty
out=$(ld); [ "$(st)" = loaded ] || echo "SETUP: load before M failed"
mswap() { q "update auth.users set email = case id when 'de00000a-0000-4000-8000-0000000000da' then '$1' when 'de00000b-0000-4000-8000-0000000000db' then '$2' else email end where id in ('de00000a-0000-4000-8000-0000000000da', 'de00000b-0000-4000-8000-0000000000db')" >/dev/null; }
mswap device.tmp@courtbook.test device.alpha@courtbook.test; mswap device.bravo@courtbook.test device.alpha@courtbook.test
CM=$(census); r1=$(rm_); r2=$(ld)
ok "M1 two fixture accounts with each other's emails: retire, remove and load refused; nothing changed" "$(echo "$r1" | grep -q "not exactly a fixture id with its own assigned email" && echo "$r2" | grep -q "not exactly a fixture id" && [ "$(census)" = "$CM" ] && [ "$(q "select email from auth.users where id = 'de00000a-0000-4000-8000-0000000000da'")" = device.bravo@courtbook.test ]; echo $?)"
mswap device.tmp@courtbook.test device.bravo@courtbook.test; mswap device.alpha@courtbook.test device.bravo@courtbook.test
q "update auth.users set email = null where id = 'de00000c-0000-4000-8000-0000000000dc'" >/dev/null
out=$(rm_); ok "M2 a fixture id with an empty email: refused" "$(echo "$out" | grep -q "not exactly a fixture id" && [ "$(census)" = "$CM" ]; echo $?)"
q "update auth.users set email = 'device.charlie@courtbook.test' where id = 'de00000c-0000-4000-8000-0000000000dc'" >/dev/null
q "insert into auth.users (id, email) values ('de00000f-0000-4000-8000-0000000000df', 'device.alpha2@courtbook.test')" >/dev/null
out=$(rm_); ok "M3 an unknown id in the fixture namespace: refused" "$(echo "$out" | grep -q "not exactly a fixture id"; echo $?)"
q "delete from auth.users where id = 'de00000f-0000-4000-8000-0000000000df'" >/dev/null
js=$(node -e 'const s=require("fs").readFileSync(".github/scripts/device-fixtures/accounts.mjs","utf8"); for (const m of s.matchAll(/\["(de0000[0-9a-f-]+)", "([a-z.@]+)"\]/g)) console.log(m[1]+" "+m[2])')
sqlist=$(psql -X -At -F ' ' -d $S -f .github/scripts/device-fixtures/fixture-ids.sql -c "select id, email from pg_temp.fx_accounts()" 2>/dev/null | grep '^de')
ok "M4 accounts.mjs and fixture-ids.sql name the same five id/email pairs" "$( [ -n "$js" ] && [ "$js" = "$sqlist" ]; echo $?)"
out=$(rm_); ok "M5 with the mapping put back: retire, wait, remove done" "$(echo "$out" | grep -q "remove: done"; echo $?)"

# ---- B: a value naming a deleted fixture account in a table without a foreign key (what a write with an old token
#      could leave if a path existed) is still a fixture row: check reports it and remove deletes it
q "insert into push_events (profile_id, what) values ('de00000a-0000-4000-8000-0000000000da', 'notice')" >/dev/null
out=$(run check); ok "B1 check reports the by-value row naming a deleted fixture account" "$(echo "$out" | grep -q "fixture rows (all tables): 1"; echo $?)"
out=$(rm_); ok "B2 remove deletes it; every table exactly as at the start" "$(echo "$out" | grep -q "remove: done" && same; echo $?)"

# ---- P (review 10 Dec): the Device Fee Club and real money. It is a real (non-demo) fee-online club; on staging a fee
#      booking there must be refused (payments_not_configured), and with any provider but 'simulated' nothing loads.
C0=$(census); out=$(ld); pb=$(q "select count(*) from payments p join bookings b on b.id = p.booking_id where b.club_id = 'de0000c2-0000-4000-8000-0000000000c2'")
ok "P1 load proves it on this database: the fee club is non-demo fee-online, a fixture player's fee booking there is refused (payments_not_configured), no payment row at the fee club" \
  "$(echo "$out" | grep -q "load: done" && [ "$(q "select payment_mode || ' ' || is_demo from clubs where id = 'de0000c2-0000-4000-8000-0000000000c2'")" = "fee_online false" ] && [ "$pb" = 0 ]; echo $?)"
T1="((((now() at time zone 'Asia/Beirut')::date + 1) + time '10:00') at time zone 'Asia/Beirut')"
pr=$(psql -X -q -At -d $S -c "set role authenticated; select set_config('request.jwt.claim.sub', 'de00000b-0000-4000-8000-0000000000db', false);" \
  -c "select reserve_quoted('de0001c2-0000-4000-8000-0000000000c2', $T1, $T1 + interval '1 hour', gen_random_uuid(), booking_quote('de0001c2-0000-4000-8000-0000000000c2', $T1, $T1 + interval '1 hour'))" 2>&1)
ok "P1b another session's fee booking at the fee club is refused too (payments_not_configured); no payment row" \
  "$(echo "$pr" | grep -q "payments_not_configured" && [ "$(q "select count(*) from payments where club_id = 'de0000c2-0000-4000-8000-0000000000c2'")" = 0 ]; echo $?)"
SM="-c courtbook.fixture_target=staging-reviewed -c courtbook.fixture_authorized=load\\ device\\ fixtures\\ on\\ staging -c courtbook.fixture_version=dfx-080-c9.1"
D0=$(fxdata)
pl=$(PGOPTIONS="$SM" psql -X -q -At -d $S -v ON_ERROR_STOP=1 -c "begin" -f "$FIXTURE_PATCHED/00-common.sql" -c "select 'provider=' || coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated')" -c "rollback" 2>&1)
ok "P3 dfx-080-c9.1's common file in staging mode leaves the session's payment provider as the database's (simulated), not whish" "$(echo "$pl" | grep -qx "provider=simulated" && [ "$(fxdata)" = "$D0" ]; echo $?)"
ok "P5 both fixture clubs are written real (non-demo): Device Desk Club at_desk, Device Fee Club fee_online" \
  "$(q "select string_agg(payment_mode || ' ' || is_demo, ',' order by id) from clubs where id::text like 'de0000c_-%'" | grep -qx "at_desk false,fee_online false"; echo $?)"
pl=$(PGOPTIONS="$SM" psql -X -q -At -d $S -v ON_ERROR_STOP=1 -c "begin" -c "update clubs set is_demo = true where id = 'de0000c2-0000-4000-8000-0000000000c2'" -f "$FIXTURE_PATCHED/00-common.sql" -c "rollback" 2>&1)
ok "P5b a Device Fee Club present as a DEMO club is refused by the common file (is_demo checked, not kept); nothing changed" \
  "$(echo "$pl" | grep -q "are not exactly Device Desk Club" && [ "$(fxdata)" = "$D0" ] && [ "$(q "select is_demo from clubs where id = 'de0000c2-0000-4000-8000-0000000000c2'")" = f ]; echo $?)"
out=$(rm_)
q "alter database $S set app.payment_provider = 'rehearsal_real'" >/dev/null
C0=$(census); out=$(ld)
ok "P2 staging with a payment provider other than simulated: load refused before anything; nothing changed" "$(echo "$out" | grep -q "payment provider other than simulated" && [ "$(census)" = "$C0" ]; echo $?)"
q "alter database $S reset app.payment_provider" >/dev/null
[ "$(fxacc)" = 0 ] || rm_ >/dev/null
# dfx-080-c9.1 (10 Dec): control, the previous common file (whish set for the staging session too)
mkdir -p "$TMP/old"; cp "$FIXTURE_PATCHED"/*.sql "$TMP/old/"
git show 2df7be08d5e0ea7fdcf57c538855add854a804b5:mobile/e2e/device-states/00-common.sql | sed "s/'dfx-080-c8.2'/'dfx-080-c9.1'/" > "$TMP/old/00-common.sql"
for f in 00-common verify booking cancellation account-switching game-creation join-requests chat notifications matchmaking; do sha256sum "$TMP/old/$f.sql" | sed "s#  .*/#  #"; done > "$TMP/old.sha256"
out=$(run load "$L" "$TMP/old" "$TMP/old.sha256")
ok "P4 control: dfx-080-c8.2's common file (whish set for the staging session too) is refused by end-load; no fixture data written" \
  "$(echo "$out" | grep -q "changed the load session's payment provider" && [ "$(fxdata)" = "0 0 0" ]; echo $?)"
[ "$(fxacc)" = 0 ] || rm_ >/dev/null

lc=$(psql -X -q -d $S -v ON_ERROR_STOP=1 -c "set courtbook.fixture_target = 'local-disposable'" -f "$FIXTURE_PATCHED/00-common.sql" 2>&1)
ok "F21 the patched common file with the LOCAL mark on a database that is not courtbook_api: refused (local rule unchanged)" "$(echo "$lc" | grep -q "refusing"; echo $?)"
lc=$(psql -X -q -d $S -v ON_ERROR_STOP=1 -c "set courtbook.fixture_target = 'staging-reviewed'" -f "$FIXTURE_PATCHED/00-common.sql" 2>&1)
ok "F22 the patched common file with the staging mark but without the load phrase: refused" "$(echo "$lc" | grep -q "refusing"; echo $?)"

echo "== Q: round 3 (10 Dec night): every real row's content, interruptions, concurrent real writes, the runner's clock"
[ "$(fxacc)" = 0 ] || rm_ >/dev/null 2>&1
same >/dev/null || echo "SETUP: Q expects the starting state"
# the real people are signed in for round 3 (kept through retire and remove)
q "insert into auth.sessions (user_id) values ('11111111-2222-4333-8444-555555555555'), ('$RP2')" >/dev/null
# round 3 compares with the real world as it is now (earlier sections made deliberate real writes, e.g. C5)
realsnap; CENSUSQ=$(census); NSNAP=$(q "select count(*) from staging_meta.real_snapshot")
NREAL=$(q "select count(*) from (select 1 from match_messages union all select 1 from payments union all select 1 from reports union all select 1 from club_staff union all select 1 from match_players) t")
dig() { local m; m=$(q "select staging_meta.real_missing()"); [ "$m" = none ] && echo same || echo "$m"; }
out=$(ld); D=$(dig)
ok "Q1 load: the content of every real row of every table is unchanged ($NSNAP real rows, $NREAL of them payments, chat, reports, staff and players)" "$(echo "$out" | grep -q "load: done" && [ "$D" = same ]; echo $?)" "$D"
out=$(ld); D=$(dig); ok "Q2 load again: still every real row unchanged" "$( [ "$D" = same ]; echo $?)" "$D"
out=$(run retire "$RT"); D=$(dig)
ok "Q3 retire: every real row unchanged (the real people's sessions kept)" "$(echo "$out" | grep -q "retired: 5" && [ "$D" = same ] && [ "$(q "select count(*) from auth.sessions where user_id::text not like 'de00000_-%'")" -ge 2 ]; echo $?)" "$D"
backdate; out=$(run remove "$R"); D=$(dig)
ok "Q4 remove: every real row's content unchanged and every table's row count as at the start of round 3" "$(echo "$out" | grep -q "remove: done" && [ "$D" = same ] && [ "$(census)" = "$CENSUSQ" ]; echo $?)" "$D"

# Q5: real writes while a LOAD is in its transaction (paused right after the guard): they are kept, nothing else moves
T0=$(q "select now()"); HEAD0=$(q "select last_seq from conversation_heads where match_id = '$RG'")
( FX_PAUSE_AFTER_GUARD=3 run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256" > "$TMP/q5.out" 2>&1 ) & QP=$!
paused || echo "SETUP: Q5 load never paused"
QB=$(q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) select c.club_id, c.id, '$RP2', (((now() at time zone 'Asia/Beirut')::date + 3) + time '19:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 3) + time '20:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 20, 0 from courts c where c.club_id::text not like 'de0000c_-%' order by c.sort limit 1 returning id" | head -1)
QM=$(q "insert into match_messages (match_id, profile_id, body) values ('$RG', '11111111-2222-4333-8444-555555555555', 'written during the load') returning id" | head -1)
wait $QP
kept=$(q "select (select count(*) from bookings where id = '$QB') + (select count(*) from match_messages where id = '$QM')")
q "delete from notifications where created_at >= '$T0' and to_jsonb(notifications)::text !~ 'de0[0-9a-f]{5}-0000-4000-8000-'; delete from push_events where at >= '$T0' and to_jsonb(push_events)::text !~ 'de0[0-9a-f]{5}-0000-4000-8000-'; delete from booking_confirmations where booking_id = '$QB'; delete from match_messages where id = '$QM'; delete from bookings where id = '$QB'" >/dev/null
# the test's own message moved its game's conversation head (the real effect of the real write): put it back
q "update conversation_heads set last_seq = $HEAD0 where match_id = '$RG'" >/dev/null
D=$(dig)
ok "Q5 a real booking and a real chat message written while a load is in progress: both kept, the load done, every other real row unchanged" \
  "$(grep -q "load: done" "$TMP/q5.out" && [ "$kept" = 2 ] && [ "$D" = same ]; echo $?)" "kept=$kept $D"
# Q6: the load's connection is killed inside its transaction: nothing of it is kept; a new load completes
run retire "$RT" >/dev/null 2>&1; backdate; run remove "$R" >/dev/null 2>&1
C0=$(census)
( FX_PAUSE_AFTER_GUARD=5 run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256" > "$TMP/q6.out" 2>&1 ) & QP=$!
paused || echo "SETUP: Q6 load never paused"
q "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$S' and query like 'select pg_sleep(%'" >/dev/null
wait $QP
FD=$(fxdata); D=$(dig)
ok "Q6 a load killed inside its transaction: no fixture club, booking or game kept (only the API-made accounts, which check reports as part way), every real row unchanged" \
  "$( ! grep -q "load: done" "$TMP/q6.out" && [ "$FD" = "0 0 0" ] && [ "$D" = same ]; echo $?)" "data=$FD $D"
out=$(ld); ok "Q6b loading again after the kill completes (state loaded)" "$(echo "$out" | grep -q "state: loaded"; echo $?)"
# Q7: retire killed inside its transaction: no account banned, nothing deleted; retire again works
SESS=$(q "insert into auth.sessions (user_id) values ('de00000a-0000-4000-8000-0000000000da') returning id" | head -1)
( FX_PAUSE_AFTER_GUARD=5 run retire "$RT" > "$TMP/q7.out" 2>&1 ) & QP=$!
paused || echo "SETUP: Q7 retire never paused"
q "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$S' and query like 'select pg_sleep(%'" >/dev/null
wait $QP
ok "Q7 a retire killed inside its transaction: no account banned and the fixture session still there (all or nothing)" \
  "$( [ "$(q "select count(*) from auth.users where id::text like 'de00000_-%' and banned_until > now()")" = 0 ] && [ "$(q "select count(*) from auth.sessions where id = '$SESS'")" = 1 ]; echo $?)"
out=$(run retire "$RT"); ok "Q7b retire again: done (5), the session deleted" "$(echo "$out" | grep -q "retired: 5" && [ "$(q "select count(*) from auth.sessions where id = '$SESS'")" = 0 ]; echo $?)"
# Q8: remove killed inside its transaction: everything still there; remove again completes
backdate; C1=$(census)
( FX_PAUSE_AFTER_GUARD=5 run remove "$R" > "$TMP/q8.out" 2>&1 ) & QP=$!
paused || echo "SETUP: Q8 remove never paused"
q "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$S' and query like 'select pg_sleep(%'" >/dev/null
wait $QP
ok "Q8 a remove killed inside its transaction: nothing removed (every table as before it), every real row unchanged" "$( [ "$(census)" = "$C1" ] && [ "$(dig)" = same ]; echo $?)"
out=$(run remove "$R"); ok "Q8b remove again: done; every table as at the start of round 3" "$(echo "$out" | grep -q "remove: done" && [ "$(census)" = "$CENSUSQ" ] && [ "$(dig)" = same ]; echo $?)"
# Q9: the runner's clock does not matter (5 hours behind or 3 days behind): every time decision is the database's
FT=$(ls /usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 2>/dev/null)
ok "Q9 the script never reads the runner's clock (no date, no shell time arithmetic)" "$( ! grep -nE '\bdate\b|\$EPOCHSECONDS|\$SECONDS|printf .%\(' .github/scripts/device-fixtures.sh >/dev/null; echo $?)"
if [ -n "$FT" ]; then
  out=$(ld)
  out=$(FXPRE="env LD_PRELOAD=$FT FAKETIME=-5h" run retire "$RT"); WHEN=$(echo "$out" | grep -o "remove possible from .* UTC")
  DBWHEN=$(q "select 'remove possible from ' || to_char(max(banned_until - interval '100 years') + interval '3900 seconds', 'YYYY-MM-DD HH24:MI') from auth.users where id::text like 'de00000_-%'")
  out2=$(FXPRE="env LD_PRELOAD=$FT FAKETIME=-3d" run remove "$R")
  ok "Q9b runner 5 h behind: the time it prints is the database's; runner 3 days behind: remove still refused (the wait is the database's)" \
     "$(echo "$WHEN" | grep -q "$(echo "$DBWHEN" | cut -c22-)" && echo "$out2" | grep -q "refusing"; echo $?)" "$WHEN | $DBWHEN"
  backdate
  out=$(FXPRE="env LD_PRELOAD=$FT FAKETIME=-5h" run remove "$R")
  ok "Q9c once the database's wait is over, remove completes whatever the runner's clock" "$(echo "$out" | grep -q "remove: done" && [ "$(census)" = "$CENSUSQ" ]; echo $?)"
else
  ok "Q9b libfaketime not available here" 1; ok "Q9c libfaketime not available here" 1
fi
D=$(dig); ok "Q10 after round 3: every table's row count and every real row's content exactly as at the start of round 3" "$( [ "$(census)" = "$CENSUSQ" ] && [ "$D" = same ]; echo $?)" "$D"
q "delete from auth.sessions where user_id in ('11111111-2222-4333-8444-555555555555', '$RP2')" >/dev/null

same; ok "F23 at the end: every table exactly as at the start" $?
echo
if [ "$FAILS" = 0 ]; then echo "STAGING DEVICE FIXTURES REHEARSAL: PASS ($n checks)"; else echo "STAGING DEVICE FIXTURES REHEARSAL: FAIL ($FAILS of $n)"; exit 1; fi
