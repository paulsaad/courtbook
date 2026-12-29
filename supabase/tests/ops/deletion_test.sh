#!/usr/bin/env bash
# The staging action deletion_test (29 Dec), on a scratch copy of courtbook_test. LOCAL / CI ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/ops/deletion_test.sh
set -u; cd "$(dirname "$0")/../../.."; PSQL=${PSQL:-psql}; T=deletion_test_db; export REF=stagingref STAGING_REF=stagingref
q() { $PSQL -X -q -At -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
end() { $PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "drop role if exists dt_login" >/dev/null 2>&1; }; end; trap end EXIT
PW=pw-$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')
$PSQL -X -q -d postgres -c "create database $T template courtbook_test" -c "create role dt_login login superuser password '$PW'" >/dev/null || exit 2
export DB="postgresql://dt_login:$PW@127.0.0.1:5432/$T"
# hosted Supabase's own columns, which the local shim leaves out
q "alter table auth.users add column if not exists created_at timestamptz default now(); alter table auth.users add column if not exists last_sign_in_at timestamptz" >/dev/null || exit 2
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — $3"; fail=$((fail+1)); fi; }
act() { env MODE="$1" ID="${2:-}" AUTHORIZE="${3-deletion test $1 ${2:-} on staging}" CONFIRM="${4-$REF}" bash .github/scripts/deletion-test.sh 2>&1; }
# everything in the database but what the action may change: compared before and after
state() { $PSQL -X -q -At -d $T <<'SQL' | md5sum
select format('select %L, count(*), md5(coalesce(string_agg(t::text, chr(10) order by t::text), '''')) from public.%I t', relname, relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname \gexec
select count(*), md5(string_agg(u::text, chr(10) order by id)) from auth.users u;
SQL
}
refuse() { local n=$1 want=$2 o=$3 b=$4; ok "$n" "$(echo "$o" | grep -q '^::error::' && echo "$o" | grep -qF -- "$want" && [ "$b" = "$(state)" ] && ! echo "$o" | grep -qF "$PW" && ! echo "$o" | grep -q '@' && echo yes)" "$o"; }
b=$(state); refuse "G1 not staging's own database marker: refused" "not the staging database" "$(act check)" "$b"
q "create schema if not exists staging_meta; create table if not exists staging_meta.applied (name text)" >/dev/null
b=$(state); refuse "G2 no such account" "must be exactly 1" "$(act check)" "$b"
X=$(q "insert into auth.users (id, email, created_at, last_sign_in_at) values (gen_random_uuid(), 'Someone+Deletion-Test@mail.test', now() - interval '10 minutes', now()) returning id"); I=${X:0:8}; [[ "$X" =~ ^[0-9a-f-]{36}$ ]] || { echo "set-up failed: $X"; exit 2; }
q "insert into auth.users (id, email, last_sign_in_at) values (gen_random_uuid(), 'deletion-test@mail.test', now()), (gen_random_uuid(), 'a+deletion-test2@mail.test', now()), (gen_random_uuid(), 'real@mail.test', now())" >/dev/null
R=$(q "select id from auth.users where email = 'real@mail.test'"); q "select set_config('request.jwt.claim.sub', '$R', false), request_account_deletion('web')" >/dev/null
q "insert into notifications (profile_id, kind, body) values ('$X', 'booking_confirmed', 'x'); insert into player_levels (profile_id, sport, level) select '$X', 'padel', 3 where not exists (select 1 from player_levels where profile_id = '$X')" >/dev/null
b=$(state); o=$(act check); ok "S1 check names it, changes nothing, prints no address" "$(echo "$o" | grep -q "^account $I .*no deletion request; used elsewhere: nowhere" && [ "$b" = "$(state)" ] && ! echo "$o" | grep -q '@' && echo yes)" "$o"
refuse "G3 another project's database" "not the staging project" "$(REF=liveref act request $I)" "$b"
refuse "G4 confirm_ref wrong" "confirm_ref" "$(act request $I "deletion test request $I on staging" other)" "$b"
refuse "G5 no authorization phrase" "authorize must be" "$(act request $I "")" "$b"
refuse "G6 the phrase of another step" "authorize must be" "$(act request $I "deletion test keep $I on staging")" "$b"
refuse "G7 another account's id" "not the one named" "$(act request ${R:0:8})" "$b"
refuse "G8 not an id (nothing reaches the database)" "8 characters" "$(act request "x'; drop--")" "$b"
refuse "G9 unknown mode" "must be check" "$(act close $I)" "$b"
refuse "G10 keep with no request" "no request to take back" "$(act keep $I)" "$b"
# not a throwaway account: each alone is enough
used() { local e; e=$(q "$2") || { ok "$1: set-up" no "$e"; return; }; b=$(state); refuse "$1" "not a throwaway account" "$(act request $I)" "$b"; ok "$1: remove refuses too" "$(act remove $I | grep -q 'not a throwaway account' && [ "$b" = "$(state)" ] && echo yes)" ""; q "$3" >/dev/null; }
used "U1 one booking, even cancelled" "set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, price_usd, source) select club_id, id, '$X', now() + interval '50 days', now() + interval '50 days 1 hour', 'cancelled', 20, 'app' from courts limit 1" "set session_replication_role = replica; delete from bookings where player_id = '$X'"
used "U2 an admin" "set session_replication_role = replica; update profiles set roles = array_append(roles, 'admin') where id = '$X'" "set session_replication_role = replica; update profiles set roles = array_remove(roles, 'admin') where id = '$X'"
used "U3 staff of a club" "set session_replication_role = replica; insert into club_staff (club_id, profile_id, role) select id, '$X', 'manager' from clubs limit 1" "set session_replication_role = replica; delete from club_staff where profile_id = '$X'"
used "U4 blocked by another player (their record)" "insert into player_blocks (blocker_id, blocked_id) values ('$R', '$X')" "delete from player_blocks where blocked_id = '$X'"
used "U7 signed in with Apple (a stored token)" "insert into apple_tokens (profile_id, apple_sub, ciphertext, nonce, key_id) values ('$X', 'sub', decode(repeat('00', 32), 'hex'), decode(repeat('00', 12), 'hex'), 'k1')" "delete from apple_tokens where profile_id = '$X'"
# hosted Supabase's owner columns (uuid, and the newer text one), where the shim leaves them out
q "alter table storage.objects add column if not exists owner uuid; alter table storage.objects add column if not exists owner_id text" >/dev/null || exit 2
used "U8 a file in Storage, by the uuid owner" "set session_replication_role = replica; insert into storage.objects (bucket_id, name, owner) values ('dt', 'dt-1', '$X')" "set session_replication_role = replica; delete from storage.objects where bucket_id = 'dt'"
used "U9 a file in Storage, by the text owner" "set session_replication_role = replica; insert into storage.objects (bucket_id, name, owner_id) values ('dt', 'dt-2', '$X')" "set session_replication_role = replica; delete from storage.objects where bucket_id = 'dt'"
q "update auth.users set created_at = now() - interval '8 days' where id = '$X'" >/dev/null; b=$(state); refuse "U5 older than 7 days: no request" "not a throwaway account" "$(act request $I)" "$b"; q "update auth.users set created_at = now() - interval '10 minutes' where id = '$X'" >/dev/null
q "insert into auth.users (id, email, last_sign_in_at) values (gen_random_uuid(), 'two+deletion-test@mail.test', now())" >/dev/null; b=$(state); refuse "U6 two such accounts" "must be exactly 1" "$(act request $I)" "$b"; q "delete from auth.users where email = 'two+deletion-test@mail.test'" >/dev/null
# the way through
b=$(state); o=$(act request $I); ok "S2 request: in the 24 hours, through the app's own function" "$(echo "$o" | grep -q "^done: account $I is in the 24 hours until" && [ "$(q "select status || requested_via from account_deletions where subject_id = '$X'")" = requestedapp ] && [ "$(q "select count(*) from account_deletions where status = 'requested'")" = 2 ] && echo yes)" "$o"
ok "S3 the app then reads what the pending screen needs" "$([ "$(q "select set_config('request.jwt.claim.sub', '$X', false)" >/dev/null; q "begin; select set_config('request.jwt.claim.sub', '$X', true); select my_account_deletion() ->> 'status'; commit" | tail -1)" = requested ] && echo yes)" ""
b=$(state); refuse "G11 a second request" "already in the 24 hours" "$(act request $I)" "$b"
ok "S4 check says how long it has" "$(act check | grep -q 'in the 24 hours, 24 h left' && echo yes)" "$(act check)"
o=$(act keep $I); ok "S5 keep takes it back; the other person's request stays" "$(echo "$o" | grep -q '^done: the request' && [ "$(q "select count(*) from account_deletions where subject_id = '$X' and status = 'requested'")" = 0 ] && [ "$(q "select status from account_deletions where subject_id = '$R'")" = requested ] && echo yes)" "$o"
act request $I >/dev/null; q "update account_deletions set status = 'closing', closing_at = now() where subject_id = '$X' and status = 'requested'" >/dev/null
b=$(state); refuse "G12 closing already ('Delete now' was confirmed): left to the automatic processing" "already under way" "$(act remove $I)" "$b"
q "delete from account_deletions where subject_id = '$X'" >/dev/null; act request $I >/dev/null
n=$(q "select count(*) from auth.users"); o=$(act remove $I)
left=$($PSQL -X -q -At -d $T <<SQL | paste -sd+ - | bc
select format('select count(*) from public.%I where %I = %L', c.relname, a.attname, '$X') from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype \gexec
SQL
)
ok "S6 remove: the account and every trace of it gone, one account fewer, the others as they were" "$(echo "$o" | grep -q "^done: account $I and everything" && [ "$left" = 0 ] && [ "$(q "select count(*) from auth.users")" = $((n-1)) ] && [ "$(q "select status from account_deletions where subject_id = '$R'")" = requested ] && echo yes)" "left $left; $o"
o=$(DB="postgresql://dt_login:wrong-$PW@127.0.0.1:5432/$T" act check); ok "E1 the database refuses the password: an error, no password shown" "$(echo "$o" | grep -q '^::error::' && ! echo "$o" | grep -qF "$PW" && echo yes)" "$(echo "$o" | sed "s/$PW/<SHOWN>/")"
# the read-only count, on the same copy
q "insert into auth.users (id, email, last_sign_in_at) values (gen_random_uuid(), 'abc@privaterelay.appleid.com', now()), (gen_random_uuid(), 'old@private.icloud.com', now() - interval '40 days')" >/dev/null
b=$(state); o=$(bash .github/scripts/run-check.sh "$DB" supabase/live/s18_accounts.sql status 2>&1); ok "C1 s18_accounts: one in the 24 hours, two who could be, one lately; nothing changed" "$(echo "$o" | grep -q "in the reversible 24 hours.* 1: ${R:0:8} by web" && echo "$o" | grep -q 'could make a 24-hour.* — 2$' && echo "$o" | grep -q 'last 14 days.* — 1$' && [ "$b" = "$(state)" ] && ! echo "$o" | grep -q '@' && echo yes)" "$o"
echo "deletion test action: $pass passed, $fail failed"; [ $fail = 0 ]
