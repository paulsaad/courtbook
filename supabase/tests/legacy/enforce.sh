#!/usr/bin/env bash
# WS3 legacy-client protection (0133 expand, the switch, 0136 restrict): direct calls to hold_slot / book_at_desk cannot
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
# The suite starts from 0133 as applied (door open). courtbook_test may already have the door closed (LEGACY_CLOSED=1,
# WS9), so the copy is put back to 0133's own starting state; every transition below is then the suite's own.
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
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
# 9 Dec (WS7): only the database owner moves the switch; the server key and every client role are refused
sw=$(sv "update app_settings set value = 'allowed' where key = 'legacy_booking'"); si=$(sv "delete from app_settings where key = 'legacy_booking'")
expect "L9b the server key (service_role) cannot reopen or remove the switch either (legacy_booking_owner_only)" "$sw|$si" "ERR legacy_booking_owner_only|ERR legacy_booking_owner_only"
expect "L9c ...while other settings stay as writable to it as before" "$(sv "update app_settings set value = value where key = 'storage_base_url'")" ""
expect "L10 once closed, an admin may switch a real club to online fees (only the other 0105 checks apply)" \
  "$(q "update clubs set is_demo = false where id = '$FEE'") $(q "select payment_mode || ':' || is_demo from clubs where id = '$FEE'")" " fee_online:false"
q "update clubs set is_demo = true where id = '$FEE'" >/dev/null   # back to the demo club (no real provider here)

# ---------------------------------------------------------------- L17: direct calls, role by role, with the doors closed (WS7)
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null
ADMIN=$(U 5); q "insert into auth.users (id, phone) values ('$ADMIN', '+96170880005'); update profiles set roles = array['admin'], rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$ADMIN'" >/dev/null
STAFF2=$(U 6); q "insert into auth.users (id, phone) values ('$STAFF2', '+96170880006'); update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$STAFF2'; insert into club_staff (club_id, profile_id) values ('$FEE', '$STAFF2')" >/dev/null
row() {   # <label> <runner...>: hold_slot | book_at_desk | hold_slot_core | book_at_desk_core | legacy_booking_allowed
  local h d hc dc la; shift
  h=$("$@" "select booking_id from hold_slot('$FEE', '$FC', $(at 11 10:00), $(at 11 11:00), gen_random_uuid())")
  d=$("$@" "select booking_id from book_at_desk('$DC', $(at 11 12:00), $(at 11 13:00), gen_random_uuid())")
  hc=$("$@" "select count(*) from hold_slot_core('$FEE', '$FC', $(at 11 14:00), $(at 11 15:00), gen_random_uuid())")
  dc=$("$@" "select count(*) from book_at_desk_core('$DC', $(at 11 16:00), $(at 11 17:00), gen_random_uuid())")
  la=$("$@" "select legacy_booking_allowed()")
  echo "$(echo "${h:0:24}" | sed 's/ERR permission denied.*/denied/;s/ERR update_required/update_required/')|$(echo "${d:0:24}" | sed 's/ERR permission denied.*/denied/;s/ERR update_required/update_required/')|$(echo "${hc:0:24}" | sed 's/ERR permission denied.*/denied/')|$(echo "${dc:0:24}" | sed 's/ERR permission denied.*/denied/')|$(echo "${la:0:24}" | sed 's/ERR permission denied.*/denied/')"
}
anonr() { q "set local role anon; $1"; }
asP() { as "$P" "$1"; }; asStaff() { as "$STAFF2" "$1"; }; asAdmin() { as "$ADMIN" "$1"; }
before=$(q "select count(*) from bookings")
expect "L17a visitor: the doors are not even callable; cores and the switch's reader denied" "$(row L17a anonr)" "denied|denied|denied|denied|denied"
expect "L17b player: doors answer update_required; cores and reader denied" "$(row L17b asP)" "update_required|update_required|denied|denied|denied"
expect "L17c club staff (no other club role exists yet): the same" "$(row L17c asStaff)" "update_required|update_required|denied|denied|denied"
expect "L17d app administrator: the same (admin rights do not open a door or reach a core)" "$(row L17d asAdmin)" "update_required|update_required|denied|denied|denied"
expect "L17e server key: doors closed too; cores denied; it may read the switch (false: closed), nothing more" "$(row L17e sv)" "update_required|update_required|denied|denied|f"
expect "L17f none of those calls created a booking" "$(q "select count(*) from bookings")" "$before"
wk=$(as "$STAFF2" "select (staff_book_req('$FEE', '$FC2', $(at 11 18:00), $(at 11 19:00), 'Walk-in', null, gen_random_uuid())) is not null")
pk=$(as "$P" "select staff_book_req('$FEE', '$FC2', $(at 11 20:00), $(at 11 21:00), 'Walk-in', null, gen_random_uuid())")
expect "L17g staff walk-ins stay available to the club's staff, refused to a player" "$wk|${pk:0:13}" "t|ERR forbidden"
expect "L17h the doors and cores run as definer with a fixed search_path (no caller path can redirect them)" \
  "$(q "select string_agg(proname || '=' || prosecdef || ':' || array_to_string(proconfig, ','), ' ' order by proname) from pg_proc where proname in ('hold_slot','book_at_desk','hold_slot_core','book_at_desk_core','reserve_quoted','legacy_booking_allowed')")" \
  "book_at_desk=true:search_path=public book_at_desk_core=true:search_path=public hold_slot=true:search_path=public hold_slot_core=true:search_path=public legacy_booking_allowed=true:search_path=public reserve_quoted=true:search_path=public"
expect "L17i no PUBLIC execute on the cores or the reader (inherited grants checked, not only explicit ones)" \
  "$(q "select count(*) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.proname in ('hold_slot_core','book_at_desk_core','legacy_booking_allowed') and a.grantee = 0 and a.privilege_type = 'EXECUTE'")" "0"
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null

# 0093 travels with the cores. Found 8 Dec by sequence.sh R2: book_at_desk_core had been copied from 0053, losing 0093's
# early refusal (checked before the courts are locked: the lock-order fix). R2 proves the body is 0093's; this checks the behaviour.
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
P3=$(U 4); q "insert into auth.users (id, phone) values ('$P3', '+96170880004'); update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$P3'" >/dev/null
as "$P3" "select request_account_deletion('web')" >/dev/null
expect "L16 a closing account cannot book through either door or reserve_quoted (0093's check is in both cores)" \
  "$(hold "$P3" "$FC" 9 16:00)|$(desk "$P3" "$DC" 9 16:00)|$(rq "$P3" "$DC" 9 18:00)" "ERR account_closed|ERR account_closed|ERR account_closed"

# ---------------------------------------------------------------- restrict (0136, staged) and rollbacks
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/staged/0136_legacy_booking_restrict.sql >/dev/null 2>&1 || bad "L11 0136 applies"
q "insert into app_settings (key, value) values ('legacy_booking', 'allowed') on conflict (key) do update set value = 'allowed'" >/dev/null
expect "L11 after 0136 the doors are closed whatever the setting says ('allowed' set again on purpose)" "$(hold "$P" "$FC" 9 10:00)|$(desk "$P" "$DC" 9 10:00)" "ERR update_required|ERR update_required"
expect "L12 after 0136 accepted-price booking still works" "$(rq "$P2" "$FC" 9 12:00)" "held"
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/staged/0136_down.sql >/dev/null 2>&1 || bad "L13 0136_down applies"
q "delete from app_settings where key = 'legacy_booking'" >/dev/null
expect "L13 0136 rolled back: the setting decides again, and with none the door stays closed (never reopened by a rollback)" "$(hold "$P" "$FC" 10 10:00)" "ERR update_required"
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0133_down.sql >/dev/null 2>&1 || bad "L14 0133_down applies"
expect "L14 0133 rolled back: hold_slot is the reviewed function again (books), no core left" \
  "$(isid "$(hold "$P" "$FC" 10 12:00)") $(q "select count(*) from pg_proc where proname in ('hold_slot_core', 'book_at_desk_core', 'legacy_booking_allowed')")" "id 0"
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0133_legacy_booking_expand.sql >/dev/null 2>&1 && ok "L15 0133 applies again after its rollback" || bad "L15 0133 re-apply"

echo; [ $status = 0 ] && echo "LEGACY ENFORCEMENT: PASS" || echo "LEGACY ENFORCEMENT: FAIL"
exit $status
