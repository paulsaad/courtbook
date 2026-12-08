#!/usr/bin/env bash
# Rehearsal of the staging device-fixture step (.github/scripts/device-fixtures.sh), LOCALLY, on a scratch database
# built like staging (every migration, the seed, a staging_meta marker). Never touches staging.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> FIXTURE_SRC=<dir with Aux's 8 files> FIXTURE_PATCHED=<dir with
#   the same files + the proposed staging mode> bash .github/tests/staging-device-fixtures.sh
set -u
cd "$(dirname "$0")/../.." || exit 2
S=courtbook_fx_staging; FAILS=0; n=0
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); sed 's/^/        | /' "$TMP/last.out" 2>/dev/null | tail -6; fi; }
q() { psql -X -At -d $S -c "$1" 2>&1; }
DB="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:5432/$S?sslmode=disable"
run() { env DB="$DB" OP="$1" AUTHORIZE="${2:-}" FIXTURE_DIR="${3:-}" FIXTURE_LIST="${4:-}" bash .github/scripts/device-fixtures.sh 2>&1 | tee "$TMP/last.out"; }
# every table's row count, and a checksum of every row not in the fixture namespace (bookings, clubs, accounts)
census() { psql -X -At -d $S -c "select string_agg(format('%s.%s=%s', schemaname, relname, n), ',' order by schemaname, relname) from (
  select schemaname, relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text::int n
    from pg_stat_user_tables where schemaname in ('public', 'auth')) t"; }
realsum() { q "select md5(coalesce((select string_agg(b::text, '|' order by b.id) from bookings b where b.court_id not in (select id from courts where club_id::text like 'de0000c_-%') and b.player_id::text not like 'de00000_-%'), '') || coalesce((select string_agg(c::text, '|' order by c.id) from clubs c where c.id::text not like 'de0000c_-%'), '') || coalesce((select string_agg(u.id::text || u.phone, '|' order by u.id) from auth.users u where u.id::text not like 'de00000_-%'), ''))"; }
fxrows() { q "select (select count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_') || ' ' || (select count(*) from clubs where id::text like 'de0000c_-%') || ' ' || (select count(*) from bookings b join courts c on c.id = b.court_id where c.club_id::text like 'de0000c_-%') || ' ' || (select count(*) from matches where organizer_id::text like 'de00000_-%')"; }

# build: like staging (all migrations, seed, marker), one real player with a real booking to prove nothing else is touched
psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null || exit 2
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
psql -q -d $S -c "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now())" >/dev/null
for f in supabase/migrations/*.sql; do
  psql -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$TMP/b.err" || { echo "SETUP build failed at $(basename "$f"): $(grep -m1 ERROR "$TMP/b.err")"; exit 2; }
  q "insert into staging_meta.applied (name, sha) values ('$(basename "$f")', 'rehearsal')" >/dev/null
  [ "$(basename "$f" | cut -c1-4)" = 0077 ] && { psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2; }
done
# Supabase's own auth.uid() (the shim reads only the older claim setting; staging is real Supabase): as api/start.sh does
q "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$\$" >/dev/null
q "insert into auth.users (id, phone) values ('11111111-2222-4333-8444-555555555555', '+96170111222')" >/dev/null
q "update profiles set name = 'Real Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null   # S1 done (the precondition)
REAL0=$(realsum); CENSUS0=$(census)

# the reviewed list for the patched files (what the committed list will hold after Aux's change is reviewed)
for f in 00-common verify booking cancellation account-switching game-creation join-requests chat; do sha256sum "$FIXTURE_PATCHED/$f.sql" | sed "s#  .*/#  #"; done > "$TMP/patched.sha256"
for f in 00-common verify booking cancellation account-switching game-creation join-requests chat; do sha256sum "$FIXTURE_SRC/$f.sql" | sed "s#  .*/#  #"; done > "$TMP/orig.sha256"
L="load device fixtures on staging"; R="remove device fixtures on staging"

out=$(run load "" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F1 load without the phrase is refused; nothing changed" "$( [ "$(fxrows)" = "0 0 0 0" ] && echo "$out" | grep -q "needs authorize"; echo $?)"
out=$(run load "$R" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F2 load with the remove phrase is refused" "$(echo "$out" | grep -q "needs authorize"; echo $?)"
out=$(run load "$L" "$FIXTURE_PATCHED" ""); ok "F3 the committed reviewed list is empty: load is refused until Aux's staging mode is reviewed" "$(echo "$out" | grep -q "no reviewed fixture files"; echo $?)"
q "alter table staging_meta.applied rename to applied_x" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F4 a database without the staging marker is refused" "$(echo "$out" | grep -q "not the staging database"; echo $?)"
q "alter table staging_meta.applied_x rename to applied" >/dev/null
q "update staging_meta.applied set name = 'x' || name where name like '0135\_%'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F5 0135 not applied: refused inside the transaction; nothing written" "$( [ "$(fxrows)" = "0 0 0 0" ] && echo "$out" | grep -q "0135 is not applied"; echo $?)"
q "update staging_meta.applied set name = substr(name, 2) where name like 'x0135%'" >/dev/null
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F6 the legacy doors open: refused (the fee club needs S1); nothing written" "$( [ "$(fxrows)" = "0 0 0 0" ] && echo "$out" | grep -q "doors are open"; echo $?)"
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null
q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F7 push delivery on: refused" "$(echo "$out" | grep -q "push delivery is not off"; echo $?)"
q "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null
out=$(run load "$L" "$FIXTURE_SRC" "$TMP/orig.sha256"); ok "F8 Aux's CURRENT files (local-only guard) are refused on staging by their own guard; nothing written" "$( [ "$(fxrows)" = "0 0 0 0" ] && echo "$out" | grep -q "refusing: device states load only into the disposable local database"; echo $?)"
cp -r "$FIXTURE_PATCHED" "$TMP/tampered"; echo "-- changed" >> "$TMP/tampered/chat.sql"
out=$(run load "$L" "$TMP/tampered" "$TMP/patched.sha256"); ok "F9 a file that is not the reviewed one (sha256) is refused before anything runs" "$(echo "$out" | grep -q "chat.sql is not the reviewed file"; echo $?)"
q "insert into auth.users (id, phone) values ('22222222-2222-4333-8444-555555555555', '+96171990002')" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); ok "F10 a real account on a fixture phone: refused; nothing written" "$( [ "$(fxrows)" = "0 0 0 0" ] && echo "$out" | grep -q "real account"; echo $?)"
q "delete from auth.users where id = '22222222-2222-4333-8444-555555555555'" >/dev/null
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); echo "$out" | tail -1 > "$TMP/load1.txt"; A=$(fxrows)
ok "F11 load: one transaction, verified by Aux's verify.sql (5 accounts, 2 clubs, bookings and games)" "$(echo "$out" | grep -q "device fixtures load: done" && [ "$(echo "$A" | cut -d' ' -f1-2)" = "5 2" ]; echo $?)"
ok "F12 nothing outside the fixtures changed (real bookings, clubs, accounts)" "$( [ "$(realsum)" = "$REAL0" ]; echo $?)"
out=$(run load "$L" "$FIXTURE_PATCHED" "$TMP/patched.sha256"); B=$(fxrows)
ok "F13 load again: idempotent (one fresh copy, the same counts, nothing duplicated)" "$(echo "$out" | grep -q "load: done" && [ "$A" = "$B" ]; echo $?)"
out=$(run check); ok "F14 check is read only and reports the rows" "$(echo "$out" | grep -q "fixture rows now (accounts clubs bookings games): $B"; echo $?)"
out=$(run remove "$L"); ok "F15 remove with the load phrase is refused" "$( [ "$(fxrows)" = "$B" ] && echo "$out" | grep -q "needs authorize"; echo $?)"
out=$(run remove "$R"); ok "F16 remove: no fixture row left, and every table's row count is exactly as before the first load" "$(echo "$out" | grep -q "remove: done" && [ "$(fxrows)" = "0 0 0 0" ] && [ "$(census)" = "$CENSUS0" ]; echo $?)"
[ "$(census)" = "$CENSUS0" ] || diff <(echo "$CENSUS0" | tr ',' '\n') <(census | tr ',' '\n') | head -10
ok "F17 nothing outside the fixtures changed after remove" "$( [ "$(realsum)" = "$REAL0" ]; echo $?)"
out=$(run remove "$R"); ok "F18 remove again: harmless" "$(echo "$out" | grep -q "remove: done" && [ "$(census)" = "$CENSUS0" ]; echo $?)"
# the local loader's protections are unchanged by the proposed staging mode
lc=$(psql -X -q -d $S -v ON_ERROR_STOP=1 -c "select set_config('courtbook.fixture_target', 'local-disposable', false)" -f "$FIXTURE_PATCHED/00-common.sql" 2>&1)
ok "F19 the patched common file with the LOCAL mark on a database that is not courtbook_api: refused (local rule unchanged)" "$(echo "$lc" | grep -q "refusing"; echo $?)"
lc=$(psql -X -q -d $S -v ON_ERROR_STOP=1 -c "select set_config('courtbook.fixture_target', 'staging-reviewed', false)" -f "$FIXTURE_PATCHED/00-common.sql" 2>&1)
ok "F20 the patched common file with the staging mark but without the load phrase: refused" "$(echo "$lc" | grep -q "refusing"; echo $?)"
ok "F21 after the refusals, still no fixture row and no change" "$( [ "$(fxrows)" = "0 0 0 0" ] && [ "$(census)" = "$CENSUS0" ]; echo $?)"
echo
if [ "$FAILS" = 0 ]; then echo "STAGING DEVICE FIXTURES REHEARSAL: PASS ($n checks)"; else echo "STAGING DEVICE FIXTURES REHEARSAL: FAIL ($FAILS of $n)"; exit 1; fi
