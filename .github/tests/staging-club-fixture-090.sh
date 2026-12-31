#!/usr/bin/env bash
# Rehearsal of the staging 0.9.0 club fixture step (.github/scripts/club-fixture-090.sh), LOCALLY, on a scratch copy
# of club090 (0001–0135 + the 0.9.0 drafts + Main's club090 fixture as the "real" data) made to look like staging (a
# staging_meta marker, Supabase's auth columns and session tables, a real person with an e-mail account) and a local
# stand-in for Supabase Auth's admin API (fake-auth-admin.mjs). Never touches staging.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> bash .github/tests/staging-club-fixture-090.sh   (after build.sh club090)
set -u
cd "$(dirname "$0")/../.." || exit 2
S=club090_cfx_staging; FAILS=0; n=0; PORT=54998
TMP=$(mktemp -d)
cleanup() { [ -n "${MOCK:-}" ] && kill "$MOCK" 2>/dev/null; rm -rf "$TMP" "/tmp/fake-auth-$PORT.mode"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1; }
trap cleanup EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); sed 's/^/        | /' "$TMP/last.out" 2>/dev/null | tail -6; fi; }
q() { psql -X -At -d $S -c "$1" 2>&1; }
DBL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:${PGPORT:-5432}/$S?sslmode=disable"
b64() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
KEY_OK="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"pwznauyioqykdwodwpvx","role":"service_role"}').c2ln"
API=https://pwznauyioqykdwodwpvx.supabase.co
run() { env DB="${XDB:-$DBL}" STAGING_SUPABASE_URL="$API" STAGING_SERVICE_ROLE_KEY="$KEY_OK" STAGING_DEVICE_PASSWORD=rehearsal-password-1 \
          FX_REHEARSAL=1 FX_API_BASE="http://127.0.0.1:$PORT" OP="$1" AUTHORIZE="${2:-}" EVIDENCE="${3:-}" \
          bash .github/scripts/club-fixture-090.sh > "$TMP/last.out" 2>&1; local rc=$?; cat "$TMP/last.out" >> "$TMP/all.out"; return $rc; }
outside() { q "select md5(concat_ws('|',
  (select string_agg(to_jsonb(b)::text, '|' order by b.id) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation is null),
  (select string_agg(to_jsonb(l)::text, '|' order by l.id) from club_ledger l join clubs c on c.id = l.club_id where c.fixture_generation is null),
  (select string_agg(to_jsonb(c)::text, '|' order by c.id) from clubs c where c.fixture_generation is null),
  (select string_agg(u.id::text || coalesce(u.email, ''), '|' order by u.id) from auth.users u where u.id::text not like 'df09%')))"; }
T0=$(psql -X -At -d postgres -c "select to_char(((now() at time zone 'Asia/Beirut')::date + 1) + time '10:00', 'YYYY-MM-DD HH24:MI')")
L="load club fixture dfx-090-club.1 on staging"; R="retire club fixture dfx-090-club.1 on staging"
V="revoke club fixture sessions on staging"; C="recover club fixture dfx-090-club.1 on staging"

# ---- build: club090 made to look like staging
psql -q -d postgres -c "drop database if exists $S" -c "create database $S template club090" >/dev/null || exit 2
q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now()); insert into staging_meta.applied values ('0135_push_token_possession.sql', 'rehearsal'), ('0149_internal_helper_grants.sql', 'rehearsal')" >/dev/null
q "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists created_at timestamptz default now(), add column if not exists encrypted_password text" >/dev/null
q "create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz default now());
   create table auth.refresh_tokens (id bigserial primary key, token text, user_id varchar(255), session_id uuid references auth.sessions(id) on delete cascade, revoked boolean default false)" >/dev/null
q "insert into auth.users (id, email, email_confirmed_at, created_at) values ('11111111-2222-4333-8444-555555555555', 'real.person@example.test', now(), '2020-01-01')" >/dev/null
node .github/tests/fake-auth-admin.mjs $PORT "$DBL" "$KEY_OK" & MOCK=$!; sleep 1; printf '' > "/tmp/fake-auth-$PORT.mode"
OUT0=$(outside)

# ---- refusals before anything
run load "load device fixtures on staging" "g1 $T0"; ok "R1 load with another phrase: refused, nothing changed" $([ $? -ne 0 ] && grep -q "needs authorize exactly" "$TMP/last.out" && [ "$(q "select count(*) from auth.users where id::text like 'df09%'")" = 0 ] && echo 0 || echo 1)
XDB="postgresql://postgres.lgujfbwunokobjxlvpuf:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" run load "$L" "g1 $T0"; ok "R2 a live address: refused" $(grep -q "LIVE project" "$TMP/last.out" && echo 0 || echo 1)
run load "$L" "g1"; ok "R3 load without T: refused" $(grep -q "needs evidence" "$TMP/last.out" && echo 0 || echo 1)
run load "$L" "g1 2026-12-12 15:00"; ok "R4 T outside 08:00–14:00: refused before any sign-in" $(grep -q "on the hour between" "$TMP/last.out" && [ "$(q "select count(*) from auth.users where id::text like 'df09%'")" = 0 ] && echo 0 || echo 1)
cp supabase/fixtures/dfx-090-club/load.sql "$TMP/load.bak"; echo "-- edited" >> supabase/fixtures/dfx-090-club/load.sql
run load "$L" "g1 $T0"; rc=$?; cp "$TMP/load.bak" supabase/fixtures/dfx-090-club/load.sql
ok "R5 an edited load.sql (not the reviewed sha256): refused" $([ $rc -ne 0 ] && grep -q "not the reviewed file" "$TMP/last.out" && echo 0 || echo 1)
q "update auth.users set email = 'club.owner.g1@courtbook.test' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
run load "$L" "g1 $T0"; ok "R6 a real account already uses a fixture e-mail: refused before any sign-in" $(grep -q "another account already uses" "$TMP/last.out" && [ "$(q "select count(*) from auth.users where id::text like 'df09%'")" = 0 ] && echo 0 || echo 1)
q "update auth.users set email = 'real.person@example.test' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
# WS5 (13 Dec): an 0.8.0 device fixture account (dfx-080) still on the database: the 0.9.0 load is refused before any sign-in
q "insert into auth.users (id, email, email_confirmed_at) values ('de00000a-0000-4000-8000-0000000000da', 'device.alpha@courtbook.test', now())" >/dev/null
run load "$L" "g1 $T0"; ok "R7 an 0.8.0 device fixture account still exists: refused before any sign-in (the two never coexist)" $(grep -q "0.8.0 device fixture" "$TMP/last.out" && [ "$(q "select count(*) from auth.users where id::text like 'df09%'")" = 0 ] && echo 0 || echo 1)
q "delete from auth.users where id = 'de00000a-0000-4000-8000-0000000000da'" >/dev/null
# WS5 (13 Dec): a staging database part-way through the 0.9.0 promotion (0136–0148 recorded, not 0149): refused before
# any sign-in (the drafts' functions exist from 0137 on, so the earlier check alone would have let the sign-ins happen)
q "delete from staging_meta.applied where name = '0149_internal_helper_grants.sql'" >/dev/null
run load "$L" "g1 $T0"; ok "R8 staging part-way through the promotion (0149 not recorded): refused before any sign-in" $(grep -q "not at the full 0.9.0 stage" "$TMP/last.out" && [ "$(q "select count(*) from auth.users where id::text like 'df09%'")" = 0 ] && echo 0 || echo 1)
q "insert into staging_meta.applied values ('0149_internal_helper_grants.sql', 'rehearsal')" >/dev/null

psql -X -At -F'|' -d $S -f docs/release/device-fixtures/ws5-090/fixture_census_090.sql | cut -d'|' -f1,3,4 > "$TMP/census.before"
psql -X -q --csv -d $S -f docs/release/device-fixtures/census-v2/fixture_census_v2_090.sql > "$TMP/census2.before"
# ---- load, verify, check
run load "$L" "g1 $T0"; ok "L1 load g1: nine sign-ins through the API, one transaction, verify 40 checks passed" $([ $? -eq 0 ] && grep -q "checks passed" "$TMP/last.out" && [ "$(q "select count(*) from auth.users where id::text like 'df090100-%' and email_confirmed_at is not null")" = 9 ] && echo 0 || echo 1)
run verify "" "g1 $T0"; ok "L2 verify alone (read only) passes" $([ $? -eq 0 ] && echo 0 || echo 1)
run check; ok "L3 check reports g1 live and its nine sign-ins" $(grep -q "dfx-090-club.1-g1 (live)" "$TMP/last.out" && grep -q "sign-ins: 9" "$TMP/last.out" && echo 0 || echo 1)
run load "$L" "g2 $T0"; ok "L4 a second generation while g1 is live: refused before any sign-in" $(grep -q "still live" "$TMP/last.out" && [ "$(q "select count(*) from auth.users where id::text like 'df090200-%'")" = 0 ] && echo 0 || echo 1)

# ---- revoke sessions without retiring
q "insert into auth.sessions (user_id) select id from auth.users where id::text like 'df090100-%'; insert into auth.refresh_tokens (token, user_id, session_id) select 't', user_id::text, id from auth.sessions" >/dev/null
q "insert into auth.sessions (user_id) values ('11111111-2222-4333-8444-555555555555')" >/dev/null
run revoke "$V" "g1"; ok "S1 revoke ends the nine sessions and their refresh tokens; the real person's session is kept; the accounts stay" \
  $([ $? -eq 0 ] && [ "$(q "select count(*) from auth.sessions where user_id::text like 'df09%'")" = 0 ] && [ "$(q "select count(*) from auth.sessions")" = 1 ] && [ "$(q "select count(*) from auth.users where id::text like 'df090100-%'")" = 9 ] && echo 0 || echo 1)

# ---- retire
q "insert into auth.sessions (user_id) select id from auth.users where id::text like 'df090100-%'" >/dev/null
run retire "$R" "g1"; ok "T1 retire g1: no sign-in, no session left, clubs hidden" $([ $? -eq 0 ] && grep -q "retired (no sign-in, no session, clubs hidden)" "$TMP/last.out" && echo 0 || echo 1)
ok "T2 everything outside the fixture identical after load and retire (bookings, ledger, clubs, accounts)" $([ "$(outside)" = "$OUT0" ] && echo 0 || echo 1)
# WS5 (13 Dec): the read-only census Paul runs on staging (docs/release/device-fixtures/ws5-090/fixture_census_090.sql):
# every public table's non-fixture rows (count and content hash) identical before the load and after the retirement
CEN=docs/release/device-fixtures/ws5-090/fixture_census_090.sql
psql -X -At -F'|' -d $S -f $CEN | cut -d'|' -f1,3,4 > "$TMP/census.after"
ok "T2b census: every public table's other rows identical before load and after retire ($(wc -l < "$TMP/census.after") tables)" $(diff -q "$TMP/census.before" "$TMP/census.after" >/dev/null && echo 0 || { diff "$TMP/census.before" "$TMP/census.after" | head -4 > "$TMP/last.out"; echo 1; })
# WS1 (13 Dec): census v2 (transitive ownership, schedule-aware) agrees: every difference explained
psql -X -q --csv -d $S -f docs/release/device-fixtures/census-v2/fixture_census_v2_090.sql > "$TMP/census2.after"
python3 -I docs/release/device-fixtures/census-v2/compare_census_v2.py "$TMP/census2.before" "$TMP/census2.after" > "$TMP/last.out" 2>&1; rc2=$?
ok "T2c census v2: PASS before load / after retire, and the retired fixture is still counted (direct $(awk -F, '$1=="T"&&$2=="clubs"{print $3}' "$TMP/census2.after") clubs)" \
  $([ $rc2 -eq 0 ] && [ "$(awk -F, '$1=="T"&&$2=="clubs"{print $3}' "$TMP/census2.after")" -ge 1 ] && echo 0 || echo 1)
run retire "$R" "g1"; ok "T3 retiring again: nothing to do" $([ $? -eq 0 ] && echo 0 || echo 1)

# ---- recovery: a load that fails after its sign-ins (here: the transaction refused by a planted conflict)
q "insert into auth.users (id, email) values ('22222222-2222-4333-8444-555555555555', 'other@example.test')" >/dev/null
q "alter table clubs add constraint cfx_block check (coalesce(fixture_generation, '') <> 'dfx-090-club.1-g2') not valid" >/dev/null
run load "$L" "g2 $T0"; rc=$?
ok "P1 a load that fails inside its transaction: no fixture data, the nine sign-ins remain and the message says how to recover" $([ $rc -ne 0 ] && grep -q "club_fixture_090_recover" "$TMP/last.out" && [ "$(q "select count(*) from clubs where fixture_generation = 'dfx-090-club.1-g2'")" = 0 ] && [ "$(q "select count(*) from auth.users where id::text like 'df090200-%'")" = 9 ] && echo 0 || echo 1)
q "alter table clubs drop constraint cfx_block" >/dev/null
run recover "$C" "g2"; ok "P2 recover removes exactly the nine unused sign-ins of g2" $([ $? -eq 0 ] && [ "$(q "select count(*) from auth.users where id::text like 'df090200-%'")" = 0 ] && [ "$(q "select count(*) from auth.users where id = '22222222-2222-4333-8444-555555555555'")" = 1 ] && echo 0 || echo 1)
run recover "$C" "g1"; ok "P3 recover on a generation that has clubs: refused (retire is the way)" $(grep -q "has clubs" "$TMP/last.out" && echo 0 || echo 1)
run load "$L" "g2 $T0"; ok "P4 the next generation loads and verifies after recovery" $([ $? -eq 0 ] && grep -q "checks passed" "$TMP/last.out" && echo 0 || echo 1)
run retire "$R" "g2"; ok "P5 and retires" $([ $? -eq 0 ] && echo 0 || echo 1)
q "delete from auth.users where id = '22222222-2222-4333-8444-555555555555'" >/dev/null   # the rehearsal's own bystander account
ok "P6 everything outside the fixtures still identical" $([ "$(outside)" = "$OUT0" ] && echo 0 || echo 1)

echo; echo "$n checks, $FAILS failed"
[ "$FAILS" = 0 ] && echo "STAGING CLUB FIXTURE 090 (rehearsal): PASS" || echo "STAGING CLUB FIXTURE 090 (rehearsal): FAIL"
exit $([ "$FAILS" = 0 ] && echo 0 || echo 1)
