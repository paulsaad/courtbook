#!/usr/bin/env bash
# WS3 legacy-client protection (0133 expand, the switch, 0134 restrict): direct calls to hold_slot / book_at_desk cannot
# get round accepted-price booking once the switch is on; existing installs keep working until then; staff walk-ins,
# cancellations and reads keep working; real clubs cannot take online fees while the door is open. Runs on a scratch
# copy of the local courtbook_test (run supabase/tests/run.sh first). CONTROL=nodoor: the doors' check removed → L4 fails.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_legacy; status=0
where=$($PSQL -At -X -d courtbook_test -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: needs the local courtbook_test (got '$where')"; exit 2;; esac
$PSQL -q -X -d postgres -c "drop database if exists $DB" -c "create database $DB template courtbook_test" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -q -X -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
q()  { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1;" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$' | tail -1; }
as() { q "set local role authenticated; set local request.jwt.claim.sub = '$1'; $2"; }
sv() { q "set local role service_role; $1"; }
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "expected '$3', got '$2'"; }
at() { echo "(((current_date + $1)::timestamp + '$2'::time) at time zone 'Asia/Beirut')"; }
U() { printf 'e8000000-0000-4000-8000-%012d' "$1"; }
P=$(U 1); P2=$(U 2); STAFF=$(U 3)
q "insert into auth.users (id, phone) values ('$P', '+96170880001'), ('$P2', '+96170880002'), ('$STAFF', '+96170880003');
   update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'e8000000-%';
   update clubs set payment_mode = 'fee_online', service_fee_usd = 1, hold_minutes = 10, max_upcoming_bookings = 20 where slug = 'batroun';
   insert into club_staff (club_id, profile_id) select id, '$STAFF' from clubs where slug = 'other'" >/dev/null
FEE=$(q "select id from clubs where slug = 'batroun'"); DESK=$(q "select id from clubs where slug = 'other'")
q "insert into courts (club_id, name, sport, sort) select '$FEE', 'zz-leg-' || n, 'padel', 980 + n from generate_series(1, 2) n;
   insert into courts (club_id, name, sport, sort) values ('$DESK', 'zz-legd-1', 'padel', 990);
   insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
     select club_id, id, 127, '00:00', '23:59', 25, 'leg' from courts where name like 'zz-leg%'" >/dev/null
FC=$(q "select id from courts where name = 'zz-leg-1'"); FC2=$(q "select id from courts where name = 'zz-leg-2'"); DC=$(q "select id from courts where name = 'zz-legd-1'")
quote() { as "$P" "select booking_quote('$1', $(at "$2" "$3"), $(at "$2" "$3") + interval '1 hour')::text"; }
rq() { local qt; qt=$(quote "$2" "$3" "$4"); as "$1" "select reserve_quoted('$2', $(at "$3" "$4"), $(at "$3" "$4") + interval '1 hour', gen_random_uuid(), '$qt'::jsonb)->>'result'"; }
hold() { as "$1" "select booking_id from hold_slot('$FEE', '$2', $(at "$3" "$4"), $(at "$3" "$4") + interval '1 hour', gen_random_uuid())"; }
desk() { as "$1" "select booking_id from book_at_desk('$2', $(at "$3" "$4"), $(at "$3" "$4") + interval '1 hour', gen_random_uuid())"; }
isid() { [[ "$1" =~ ^[0-9a-f-]{36}$ ]] && echo id || echo "$1"; }
mine() { q "select count(*) from bookings where player_id = '$1'"; }

if [ "${CONTROL:-}" = nodoor ]; then
  q "create or replace function legacy_booking_allowed() returns boolean language sql stable as \$\$ select true \$\$" >/dev/null
  echo "CONTROL nodoor: the doors never close"
fi

# ---------------------------------------------------------------- L1 expand: everything as before
expect "L1 after 0133 the door is open ('allowed'): an old client's hold_slot and book_at_desk still book" \
  "$(q "select value from app_settings where key = 'legacy_booking'") $(isid "$(hold "$P" "$FC" 3 10:00)") $(isid "$(desk "$P" "$DC" 3 10:00)")" "allowed id id"
expect "L2 the public functions keep their signatures and results (PostgREST sees no change)" \
  "$(q "select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')=' || pg_get_function_result(p.oid), ' | ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('hold_slot', 'book_at_desk')")" \
  "book_at_desk(p_court uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_token uuid)=TABLE(booking_id uuid, price_usd numeric, already boolean) | hold_slot(p_club uuid, p_court uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_token uuid)=TABLE(booking_id uuid, payment_id uuid, amount_usd numeric, fee_usd numeric, total_usd numeric, hold_expires_at timestamp with time zone, already boolean)"
c1=$(as "$P" "select count(*) from hold_slot_core('$FEE', '$FC2', $(at 4 10:00), $(at 4 11:00), gen_random_uuid())")
c2=$(q "set local role anon; select count(*) from book_at_desk_core('$DC', $(at 4 10:00), $(at 4 11:00), gen_random_uuid())")
c3=$(sv "select count(*) from hold_slot_core('$FEE', '$FC2', $(at 4 10:00), $(at 4 11:00), gen_random_uuid())")
c4=$(as "$P" "select legacy_booking_allowed()")
expect "L3 the reviewed bodies (cores) and the switch's reader cannot be called by a player, anonymously or with the server key" \
  "${c1:0:28}|${c2:0:28}|${c3:0:28}|${c4:0:28}" "ERR permission denied for fu|ERR permission denied for fu|ERR permission denied for fu|ERR permission denied for fu"
r1=$(rq "$P2" "$FC2" 5 10:00); r2=$(rq "$P2" "$DC" 5 12:00)
expect "L3b accepted-price booking works with the door open (online fee → held, desk → booked)" "$r1 $r2" "held booked"
ft=$(q "update clubs set payment_mode = 'fee_online' where id = '$DESK'"); fd=$(q "update clubs set is_demo = false where id = '$FEE'")
expect "L3c while the door is open no real club can take online fees (switching one, or making a fee-online demo club real)" "$ft|$fd" "ERR legacy_booking_open|ERR legacy_booking_open"

# ---------------------------------------------------------------- the switch (a reviewed workflow step)
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null
n0=$(mine "$P")
h=$(hold "$P" "$FC" 6 10:00); d=$(desk "$P" "$DC" 6 10:00)
expect "L4 switch on: direct hold_slot and book_at_desk are refused by name (update_required) and create nothing" "$h|$d|$(mine "$P")" "ERR update_required|ERR update_required|$n0"
expect "L5 accepted-price booking is the way in, both modes" "$(rq "$P" "$FC" 6 12:00) $(rq "$P" "$DC" 6 14:00)" "held booked"
B=$(q "select id from bookings where player_id = '$P' and status = 'confirmed' order by created_at limit 1")
HB=$(q "select id from bookings where player_id = '$P' and status = 'pending' order by created_at desc limit 1")
cb=$(as "$P" "select cancel_booking('$B')::text")
expect "L6 existing reservations stay readable and cancellable; a hold can still be released" \
  "$(as "$P" "select count(*) > 0 from bookings where player_id = '$P'") ${cb:-done} $(q "select status from bookings where id = '$B'") $(as "$P" "select release_hold('$HB')")" "t done cancelled released"
w=$(as "$STAFF" "select (staff_book_req('$DESK', '$DC', $(at 7 10:00), $(at 7 11:00), 'Walk-in', null, gen_random_uuid())) is not null")
expect "L7 staff walk-ins keep working (staff_book_req)" "$w" "t"
q "delete from app_settings where key = 'legacy_booking'" >/dev/null
expect "L8 the setting missing: closed (fails closed)" "$(hold "$P" "$FC" 8 10:00)" "ERR update_required"
q "insert into app_settings (key, value) values ('legacy_booking', 'yes')" >/dev/null
expect "L8b any value but exactly 'allowed': closed" "$(desk "$P" "$DC" 8 10:00)" "ERR update_required"
pw=$(as "$P" "update app_settings set value = 'allowed' where key = 'legacy_booking'")
expect "L9 a player cannot open the door (app_settings is not writable to clients)" "${pw:0:28}" "ERR permission denied for ta"
expect "L10 once closed, an admin may switch a real club to online fees (only the other 0105 checks apply)" \
  "$(q "update clubs set is_demo = false where id = '$FEE'") $(q "select payment_mode || ':' || is_demo from clubs where id = '$FEE'")" " fee_online:false"
q "update clubs set is_demo = true where id = '$FEE'" >/dev/null   # back to the demo club (no real provider here)

# 0093 travels with the cores. Found 8 Dec by sequence.sh R2: book_at_desk_core had been copied from 0053, losing 0093's
# early refusal (checked before the courts are locked: the lock-order fix). R2 proves the body is 0093's; this checks the behaviour.
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
P3=$(U 4); q "insert into auth.users (id, phone) values ('$P3', '+96170880004'); update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$P3'" >/dev/null
as "$P3" "select request_account_deletion('web')" >/dev/null
expect "L16 a closing account cannot book through either door or reserve_quoted (0093's check is in both cores)" \
  "$(hold "$P3" "$FC" 9 16:00)|$(desk "$P3" "$DC" 9 16:00)|$(rq "$P3" "$DC" 9 18:00)" "ERR account_closed|ERR account_closed|ERR account_closed"

# ---------------------------------------------------------------- restrict (0134, staged) and rollbacks
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/staged/0134_legacy_booking_restrict.sql >/dev/null 2>&1 || bad "L11 0134 applies"
q "insert into app_settings (key, value) values ('legacy_booking', 'allowed') on conflict (key) do update set value = 'allowed'" >/dev/null
expect "L11 after 0134 the doors are closed whatever the setting says ('allowed' set again on purpose)" "$(hold "$P" "$FC" 9 10:00)|$(desk "$P" "$DC" 9 10:00)" "ERR update_required|ERR update_required"
expect "L12 after 0134 accepted-price booking still works" "$(rq "$P2" "$FC" 9 12:00)" "held"
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/staged/0134_down.sql >/dev/null 2>&1 || bad "L13 0134_down applies"
q "delete from app_settings where key = 'legacy_booking'" >/dev/null
expect "L13 0134 rolled back: the setting decides again, and with none the door stays closed (never reopened by a rollback)" "$(hold "$P" "$FC" 10 10:00)" "ERR update_required"
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0133_down.sql >/dev/null 2>&1 || bad "L14 0133_down applies"
expect "L14 0133 rolled back: hold_slot is the reviewed function again (books), no core left" \
  "$(isid "$(hold "$P" "$FC" 10 12:00)") $(q "select count(*) from pg_proc where proname in ('hold_slot_core', 'book_at_desk_core', 'legacy_booking_allowed')")" "id 0"
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0133_legacy_booking_expand.sql >/dev/null 2>&1 && ok "L15 0133 applies again after its rollback" || bad "L15 0133 re-apply"

echo; [ $status = 0 ] && echo "LEGACY ENFORCEMENT: PASS" || echo "LEGACY ENFORCEMENT: FAIL"
exit $status
