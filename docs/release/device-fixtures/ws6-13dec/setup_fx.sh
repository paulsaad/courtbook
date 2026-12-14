#!/usr/bin/env bash
# WS6 rehearsal database: a local copy built like staging at 0135 (int e7209cba), with the reviewed dfx-080-c9.1
# fixture files loaded through the SAME transaction the staging workflow runs (guard, closure, snapshot, Aux's files,
# verify, end-load). Accounts are inserted directly (stand-in for the Auth admin API). Local only; never staging.
set -u
cd "${REPO:?a checkout of int/pilot-26nov-staging (the 0.8.0 line)}" || exit 2
S=${S:-fx080_audit}; H=.github/scripts/device-fixtures; FX=${FX:?a folder with the dfx-080-c9.1 files (git show 2af15931:mobile/e2e/device-states/NAME.sql)}
P="sudo -u postgres psql -X -q -d $S -v ON_ERROR_STOP=1"
q() { sudo -u postgres psql -X -At -d $S -c "$1" 2>&1; }
sudo -u postgres psql -X -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null || exit 2
$P -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
q "alter table auth.users add column email_confirmed_at timestamptz, add column created_at timestamptz default now(), add column encrypted_password text, add column banned_until timestamptz" >/dev/null
q "create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade, created_at timestamptz default now()); create table auth.refresh_tokens (id bigserial primary key, user_id varchar(255), session_id uuid references auth.sessions (id) on delete cascade, token text)" >/dev/null
q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now())" >/dev/null
for f in supabase/migrations/*.sql; do
  $P -1 -f "$f" >/dev/null 2>/tmp/fxb.err || { echo "build failed at $(basename "$f"): $(grep -m1 ERROR /tmp/fxb.err)"; exit 2; }
  q "insert into staging_meta.applied (name, sha) values ('$(basename "$f")', 'rehearsal')" >/dev/null
  [ "$(basename "$f" | cut -c1-4)" = 0077 ] && { $P -f supabase/seed.sql >/dev/null || exit 2; }
done
q "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$\$" >/dev/null
# a real world next to the fixtures: a real person with a booking on the demo club
q "insert into auth.users (id, phone, email, email_confirmed_at, created_at) values ('11111111-2222-4333-8444-555555555555', '+96170111222', 'real.person@example.test', now(), '2020-01-01')" >/dev/null
q "update profiles set name = 'Real Person', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) select c.club_id, c.id, '11111111-2222-4333-8444-555555555555', (((now() at time zone 'Asia/Beirut')::date + 1) + time '18:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 1) + time '19:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0 from courts c order by c.id limit 1" >/dev/null
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null
# the five staging email accounts (what accounts.mjs ensure makes through the admin API)
q "insert into auth.users (id, email, email_confirmed_at) values
  ('de00000a-0000-4000-8000-0000000000da', 'device.alpha@courtbook.test', now()), ('de00000b-0000-4000-8000-0000000000db', 'device.bravo@courtbook.test', now()),
  ('de00000c-0000-4000-8000-0000000000dc', 'device.charlie@courtbook.test', now()), ('de00000d-0000-4000-8000-0000000000dd', 'device.staff@courtbook.test', now()),
  ('de00000e-0000-4000-8000-0000000000de', 'device.admin@courtbook.test', now())" >/dev/null
SC="booking cancellation account-switching game-creation join-requests chat notifications matchmaking"
args=(-1 -c "select set_config('courtbook.fixture_target', 'staging-reviewed', false), set_config('courtbook.fixture_authorized', 'load device fixtures on staging', false), set_config('courtbook.fixture_op', 'load', false), set_config('courtbook.fixture_version', 'dfx-080-c9.1', false)"
      -f $H/fixture-ids.sql -f $H/guard.sql -f $H/closure.sql -f $H/begin.sql -f $H/remove-data.sql -f $FX/00-common.sql)
for s in $SC; do args+=(-f $FX/$s.sql); done
args+=(-v scenarios="$SC" -f $FX/verify.sql -f $H/end-load.sql)
sudo -u postgres psql -X -q -d $S -v ON_ERROR_STOP=1 "${args[@]}" > /tmp/fxload.out 2>&1 || { grep -m3 -E "ERROR|refusing" /tmp/fxload.out; exit 1; }
echo "loaded: $(q "select (select count(*) from auth.users where id::text like 'de00000_-%') || ' accounts, ' || (select count(*) from clubs where id::text like 'de0000c_-%') || ' clubs, ' || (select count(*) from bookings where club_id::text like 'de0000c_-%') || ' bookings, ' || (select count(*) from matches where organizer_id::text like 'de00000_-%') || ' games'")"
