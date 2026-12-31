#!/usr/bin/env bash
# M1 (PR #292 §8.1; contract docs/notifications/CONTRACT-080.md §1). Builds its own scratch database from the migrations
# UP TO 0125 (stage E), probes it, then applies 0126 (stage R) ON THAT DATA and probes again. LOCAL ONLY / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/m1/m1.sh
# Actors: player P (own bookings at club A), player Q (another player at A), staff SA (club A), staff SAB (clubs A and
# B), admin AD, anonymous. Each has a booking of their own at A, so "own only" is visible as a count.
# CONTROL=invoker   after R, courts_keep_booked_active is put back to SECURITY INVOKER: G1 must FAIL (a staff member
#                   could deactivate a court a player has booked: the regression 0126's part G prevents).
# CONTROL=policy    after R, the bookings read policy keeps its staff branch: R1/R2 must FAIL.
# CONTROL=cancel    after R, cancel_booking keeps the staff path (0105 body): R5 must FAIL.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
DB=courtbook_m1
status=0
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
QUIET="-c 'set client_min_messages to warning'"
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 $QUIET -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  [ "$(basename $f | cut -c1-4)" \> "0125" ] && continue
  eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 $QUIET -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 2; }
done
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 $QUIET -f supabase/seed.sql >/dev/null || exit 2

q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
qr() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "rollback;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
check() { if echo "$2" | tr "\n" " " | sed "s/ $//" | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1'; set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';"; }
anon() { echo "set local role anon; set local request.jwt.claim.sub = '';"; }
U() { printf 'e1000000-0000-4000-8000-%012d' "$1"; }
P=$(U 1); QP=$(U 2); SA=$(U 3); SAB=$(U 4); AD=$(U 5)
BP=$(U 11); BQ=$(U 12); BSA=$(U 13); BSAB=$(U 14); BAD=$(U 15); BQ2=$(U 16)
BQP=$BQ   # QP's own booking, so ${!own} resolves for every actor

$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
insert into auth.users (id, phone) values ('$P','+96171990001'), ('$QP','+96171990002'), ('$SA','+96171990003'), ('$SAB','+96171990004'), ('$AD','+96171990005');
update profiles set name = 'zz m1 ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('$P','$QP','$SA','$SAB','$AD');
update profiles set roles = '{player,admin}' where id = '$AD';
insert into clubs (name, slug) values ('M1 Other Club', 'm1-other');
insert into courts (club_id, name, sport) select id, 'M1 Other 1', 'padel' from clubs where slug = 'm1-other';
insert into club_staff (club_id, profile_id) select id, '$SA' from clubs where slug = 'batroun';
insert into club_staff (club_id, profile_id) select id, '$SAB' from clubs where slug in ('batroun', 'm1-other');
-- one booking each at club A (batroun), tomorrow, on distinct hours of court 'Padel 1'; Q has a second one on 'Padel 2'
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd, client_token)
select v.id, c.club_id, c.id, v.who, ((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '1 day 9 hours') at time zone 'Asia/Beirut') + v.h * interval '1 hour',
       ((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '1 day 9 hours') at time zone 'Asia/Beirut') + (v.h + 1) * interval '1 hour', 'confirmed', 'app', v.who, 20, 1,
       ('e1000000-0000-4000-8000-0000000000' || lpad(v.h::text, 2, '0'))::uuid
  from courts c, (values ('$BP'::uuid, '$P'::uuid, 1), ('$BQ', '$QP', 2), ('$BSA', '$SA', 3), ('$BSAB', '$SAB', 4), ('$BAD', '$AD', 5)) v(id, who, h)
 where c.name = 'Padel 1';
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd)
select '$BQ2', c.club_id, c.id, '$QP', ((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '1 day 9 hours') at time zone 'Asia/Beirut') + interval '6 hours', ((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '1 day 9 hours') at time zone 'Asia/Beirut') + interval '7 hours',
       'confirmed', 'app', '$QP', 20, 1 from courts c where c.name = 'Padel 2';
insert into payments (booking_id, club_id, profile_id, provider, amount_usd, fee_usd, total_usd, status, kind)
select b.id, b.club_id, b.player_id, 'simulated', 20, 1, 21, 'paid', 'court_and_fee' from bookings b where b.id in ('$BP', '$BQ');
SQL
CLUB=$($PSQL -At -d $DB -c "select id from clubs where slug = 'batroun'")
CLUB_B=$($PSQL -At -d $DB -c "select id from clubs where slug = 'm1-other'")
COURT1=$($PSQL -At -d $DB -c "select id from courts where name = 'Padel 1'")
FROM=$($PSQL -At -d $DB -c "select ((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '1 day 9 hours') at time zone 'Asia/Beirut') - interval '9 hours'"); TO=$($PSQL -At -d $DB -c "select ((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '1 day 9 hours') at time zone 'Asia/Beirut') + interval '15 hours'")

table_bookings() { q "$(as $1) select count(*) from bookings where club_id = '$CLUB';"; }
table_payments() { q "$(as $1) select count(*) from payments where club_id = '$CLUB';"; }

echo "=== stage E (0125 only): new functions; nothing existing changed"
check "E0 0126 is not applied yet (policy still has its staff branch)" "$(q "select qual from pg_policies where policyname = 'bookings: read';")" "is_staff_of"
check "E1 unchanged: staff SA still reads all 6 club-A bookings through the table (existing website keeps working)" "$(table_bookings $SA)" "^6$"
check "E1b unchanged: player P reads only own through the table" "$(table_bookings $P)" "^1$"
for who in P QP SA SAB AD; do
  id=${!who}; own=B$who
  check "E2 $who: my_booking(own) is one row, my_booking(another's) is none" \
    "$(q "$(as $id) select count(*) from my_booking('${!own}');") $(q "$(as $id) select count(*) from my_booking('$BQ2');")" \
    "^1 $( [ $who = QP ] && echo 1 || echo 0)$"
  owns="'${!own}'"; [ $who = QP ] && owns="'$BQ','$BQ2'"
  check "E3 $who: my_postable_bookings lists exactly own" \
    "$(q "$(as $id) select count(*) filter (where id in ($owns)) || '/' || count(*) from my_postable_bookings();")" "^$( [ $who = QP ] && echo 2/2 || echo 1/1)$"
  check "E4 $who: my_bookings_money(every booking) returns only own" \
    "$(q "$(as $id) select count(*) from my_bookings_money(array['$BP','$BQ','$BSA','$BSAB','$BAD','$BQ2']::uuid[]);")" "^$( [ $who = QP ] && echo 2 || echo 1)$"
  check "E5 $who: my_booking_payment of P's paid booking: only P gets it" \
    "$(q "$(as $id) select count(*) from my_booking_payment('$BP');")" "^$( [ $who = P ] && echo 1 || echo 0)$"
done
check "E6 my_booking_by_token: own token found, another's token not" \
  "$(q "$(as $P) select count(*) from my_booking_by_token('e1000000-0000-4000-8000-000000000001');") $(q "$(as $P) select count(*) from my_booking_by_token('e1000000-0000-4000-8000-000000000002');")" "^1 0$"
check "E7 anonymous: every my_* refused (no execute grant or not_authenticated)" \
  "$(q "$(anon) select * from my_postable_bookings();") $(q "$(anon) select * from my_booking('$BP');")" "^ERR (permission denied|not_authenticated).*ERR (permission denied|not_authenticated)"
check "E8 desk_bookings: SA and SAB and AD see the 6 club-A bookings; P is refused" \
  "$(q "$(as $SA) select count(*) from desk_bookings('$CLUB', '$FROM', '$TO');") $(q "$(as $SAB) select count(*) from desk_bookings('$CLUB', '$FROM', '$TO');") $(q "$(as $AD) select count(*) from desk_bookings('$CLUB', '$FROM', '$TO');") $(q "$(as $P) select count(*) from desk_bookings('$CLUB', '$FROM', '$TO');")" \
  "^6 6 6 ERR forbidden$"
check "E9 desk_bookings: SA is refused at club B; a range over 8 days is refused" \
  "$(q "$(as $SA) select count(*) from desk_bookings('$CLUB_B', '$FROM', '$TO');") $(q "$(as $SA) select count(*) from desk_bookings('$CLUB', '$FROM', '$FROM'::timestamptz + interval '9 day');")" \
  "^ERR forbidden ERR bad_input$"
check "E10 desk_booking: SA sees Q's booking; P and another club's staff see none" \
  "$(q "$(as $SA) select count(*) from desk_booking('$BQ');") $(q "$(as $P) select count(*) from desk_booking('$BQ');")" "^1 0$"
check "E11 desk_occupancy returns when, never who: its columns" \
  "$(q "select pg_get_function_result('desk_occupancy(uuid,timestamptz,timestamptz,uuid[])'::regprocedure);")" \
  "^TABLE\(court_id uuid, start_at timestamp with time zone, end_at timestamp with time zone, status text, hold_expires_at timestamp with time zone\)$"
check "E12 desk_cancelled_bookings: the name only, no phone, price, fee, payment or player id" \
  "$(q "select pg_get_function_result('desk_cancelled_bookings(uuid,timestamptz,timestamptz)'::regprocedure);")" \
  "^TABLE\(id uuid, court_id uuid, guest_name text, start_at timestamp with time zone, end_at timestamp with time zone, cancelled_at timestamp with time zone\)$"
check "E13 desk_payment_states: SA sees club-A payments; P sees none through it" \
  "$(q "$(as $SA) select count(*) from desk_payment_states(array['$BP','$BQ']::uuid[]);") $(q "$(as $P) select count(*) from desk_payment_states(array['$BP','$BQ']::uuid[]);")" "^2 0$"
check "E14 admin_booking_summary: admin gets the booking with its payment; SA is refused" \
  "$(q "$(as $AD) select (admin_booking_summary('$BP')->'payments'->0->>'status') || ' ' || (admin_booking_summary('$BP')->'clubs'->>'name');") $(q "$(as $SA) select admin_booking_summary('$BP');")" \
  "^paid .+ ERR forbidden$"
check "E15 desk_walk_in_landed is false for an app booking and for another club's staff" \
  "$(q "$(as $SA) select desk_walk_in_landed('$COURT1', '$FROM'::timestamptz + interval '1 hour', '$FROM'::timestamptz + interval '2 hour', 'x');")" "^f$"
check "E16 club_cancel_booking: a player is refused (not_found, as for a booking that does not exist), and nothing changes" \
  "$(qr "$(as $P) select club_cancel_booking('$BQ', false);") $(q "select status from bookings where id = '$BQ';")" "^ERR not_found confirmed$"
check "E17 club_cancel_booking: SA cancels Q's booking as 'player asked' (rolled back)" \
  "$(qr "$(as $SA) select club_cancel_booking('$BQ', false); select status from bookings where id = '$BQ';")" "cancelled$"
check "E18 club_cancel_booking, club-caused: SA cancels Q's paid booking; its payment follows the 0105 rule (rolled back)" \
  "$(qr "$(as $SA) select club_cancel_booking('$BQ', true); select b.status || ' ' || p.status from bookings b join payments p on p.booking_id = b.id where b.id = '$BQ';")" "cancelled refund_due$"
check "E19 club_cancel_booking club-caused on the caller's OWN booking: refused" \
  "$(qr "$(as $SA) select club_cancel_booking('$BSA', true);")" "ERR forbidden"
BB=$(U 17)
q "insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd)
   select '$BB', c.club_id, c.id, '$QP', '$FROM'::timestamptz + interval '10 hours', '$FROM'::timestamptz + interval '11 hours', 'confirmed', 'app', '$QP', 20, 1 from courts c where c.name = 'M1 Other 1';" | grep ERR
check "E20 club_cancel_booking: another club's booking and a booking that does not exist answer the same (§9, no existence disclosure)" \
  "$(qr "$(as $SA) select club_cancel_booking('$BB', false);") $(qr "$(as $SA) select club_cancel_booking(gen_random_uuid(), false);") $(q "select status from bookings where id = '$BB';")" "^ERR not_found ERR not_found confirmed$"
check "E21 owner columns (Aux, §7): my_booking has player_id and court_id; my_booking_payment booking_id and profile_id; money and token rows player_id" \
  "$(q "$(as $P) select (player_id = '$P')::text || '/' || (court_id = '$COURT1')::text from my_booking('$BP');") $(q "$(as $P) select (booking_id = '$BP' and profile_id = '$P')::text from my_booking_payment('$BP');") $(q "$(as $P) select bool_and(player_id = '$P')::text from my_bookings_money(array['$BP','$BQ']::uuid[]);") $(q "$(as $P) select (player_id = '$P')::text from my_booking_by_token('e1000000-0000-4000-8000-000000000001');")" \
  "^true/true true true true$"
GM=$(U 18)
q "insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode, booking_id)
   select '$GM', b.club_id, 'padel', '$P', b.start_at, b.end_at, 3, 'open', 'open', b.id from bookings b where b.id = '$BP';" >/dev/null
check "E22 my_postable_bookings: player_id, and game_id = the live game on that booking (null without one)" \
  "$(q "$(as $P) select (player_id = '$P')::text || '/' || coalesce(game_id::text, 'null') from my_postable_bookings() order by start_at;")" "^true/$GM$"
check "E22b ...a cancelled game is not reported" \
  "$(qr "update matches set status = 'cancelled' where id = '$GM'; $(as $P) select coalesce(game_id::text, 'null') from my_postable_bookings();")" "^null$"
A0=$(q "select count(*) from admin_support_access;")
q "$(as $AD) select admin_booking_summary('$BQ') is not null;" >/dev/null
q "$(as $AD) select count(*) from desk_bookings('$CLUB', '$FROM', '$TO');" >/dev/null
q "$(as $SA) select count(*) from desk_bookings('$CLUB', '$FROM', '$TO');" >/dev/null
q "$(as $SAB) select count(*) from desk_booking('$BQ');" >/dev/null
check "E23 admin support access is recorded by the database itself: the admin's summary and desk reads (2 rows); the club's own staff none" \
  "$(( $(q "select count(*) from admin_support_access;") - A0 )) $(q "select string_agg(action, ',' order by id) from (select * from admin_support_access order by id desc limit 2) x;") $(q "select count(*) from admin_support_access where admin_id <> '$AD';")" \
  "^2 admin_booking_summary,desk_bookings 0$"
check "E24 the record holds who, when, what, which club or booking: no contents" \
  "$(q "select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'admin_support_access';")" "^id,at,admin_id,action,club_id,booking_id$"
check "E25 players, staff and visitors cannot read or change the record" \
  "$(q "$(as $SA) select count(*) from admin_support_access;") $(q "$(as $AD) delete from admin_support_access;") $(q "$(anon) select count(*) from admin_support_access;")" \
  "^ERR permission denied.* ERR permission denied.* ERR permission denied"
check "E26 if the record cannot be written, the admin lookup fails (never an unrecorded access)" \
  "$(qr "create function zz_no() returns trigger language plpgsql as \$\$ begin raise exception 'audit down'; end \$\$; create trigger zz_no before insert on admin_support_access for each row execute function zz_no(); $(as $AD) select admin_booking_summary('$BQ');")" "ERR audit down"

echo "=== stage R: apply 0126 to this database (rehearsal of the real step)"
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 $QUIET -f supabase/migrations/0126_m1_restrict.sql >/dev/null || { echo "FAIL 0126 did not apply"; exit 1; }
case "${CONTROL:-}" in
  "") ;;
  invoker) $PSQL -q -d $DB -c "alter function courts_keep_booked_active() security invoker;" >/dev/null; echo "CONTROL: court guard back to invoker" ;;
  policy) $PSQL -q -d $DB -c "alter policy \"bookings: read own\" on bookings using (player_id = auth.uid() or is_staff_of(club_id));" >/dev/null; echo "CONTROL: bookings policy keeps staff" ;;
  cancel) awk '/^create or replace function cancel_booking\(/{p=1} p{print} p&&/^end \$\$;/{exit}' supabase/migrations/0105_fee_online_payments.sql | $PSQL -q -d $DB >/dev/null; echo "CONTROL: cancel_booking with its staff path" ;;
  *) echo "unknown CONTROL=$CONTROL"; exit 2 ;;
esac
for who in P QP SA SAB AD; do
  id=${!who}
  check "R1 $who: the bookings table returns only own rows (staff and admin included)" "$(table_bookings $id)" "^$( [ $who = QP ] && echo 2 || echo 1)$"
  check "R2 $who: the payments table returns only own rows" "$(table_payments $id)" "^$( [ $who = P ] || [ $who = QP ] && echo 1 || echo 0)$"
  check "R3 $who: cancel_booking on another player's booking -> not_found, nothing changed" \
    "$(qr "$(as $id) select cancel_booking('$( [ $who = P ] && echo $BQ || echo $BP)', false);")" "^ERR not_found$"
done
check "R4 cancel_booking(own) cancels with the player's rules (rolled back)" \
  "$(qr "$(as $P) select cancel_booking('$BP', false); select status from bookings where id = '$BP';")" "cancelled$"
check "R5 staff SA can no longer cancel Q's booking through cancel_booking, with either choice" \
  "$(qr "$(as $SA) select cancel_booking('$BQ', false);") $(qr "$(as $SA) select cancel_booking('$BQ', true);")" "^ERR not_found ERR forbidden$"
check "R6 staff and admin keep their OWN bookings: read and cancel (rolled back)" \
  "$(q "$(as $SA) select count(*) from my_booking('$BSA');") $(qr "$(as $AD) select cancel_booking('$BAD', false); select status from bookings where id = '$BAD';")" "^1 .*cancelled$"
check "R7 the desk still works through its functions after R: SA reads the day and cancels Q's booking (rolled back)" \
  "$(q "$(as $SA) select count(*) from desk_bookings('$CLUB', '$FROM', '$TO');") $(qr "$(as $SA) select club_cancel_booking('$BQ', true); select status from desk_booking('$BQ');")" "^6 .*cancelled$"
check "R8 OTA 2's own calls still work for a player: own booking by id from the table, own payment, own cancel (rolled back)" \
  "$(q "$(as $QP) select count(*) from bookings where id = '$BQ';") $(q "$(as $QP) select count(*) from payments where booking_id = '$BQ';") $(qr "$(as $QP) select cancel_booking('$BQ', false); select status from bookings where id = '$BQ';")" \
  "^1 1 .*cancelled$"
check "G1 a staff member cannot deactivate a court only ANOTHER player has booked (Padel 2: Q's booking alone; a direct courts update, as the club settings do)" \
  "$(qr "$(as $SA) update courts set active = false where name = 'Padel 2';")" "ERR court_has_bookings"
check "G1b positive control: the same staff member can deactivate a court with no bookings (rolled back)" \
  "$(qr "$(as $SA) update courts set active = false where name = 'Padel 3' returning 'off';")" "^off$"
check "C1 catalogue: no read policy on bookings or payments mentions is_staff_of or is_admin" \
  "$(q "select count(*) from pg_policies where tablename in ('bookings','payments') and cmd = 'SELECT' and qual ~ '(is_staff_of|is_admin)';")" "^0$"
check "C2 catalogue: cancel_booking has no staff branch" \
  "$(q "select prosrc ~ 'is_staff_of' from pg_proc where proname = 'cancel_booking';")" "^f$"
check "C3 catalogue: the three trigger guards are SECURITY DEFINER" \
  "$(q "select string_agg(proname || '=' || prosecdef, ' ' order by proname) from pg_proc where proname in ('courts_keep_booked_active','reject_block_over_booking','reject_booking_over_block');")" \
  "^courts_keep_booked_active=true reject_block_over_booking=true reject_booking_over_block=true$"
check "C4 catalogue: the only non-definer functions reading bookings/payments are the two whose every caller is a definer (string literals ignored: 0124's push_category returns the word 'bookings')" \
  "$(q "select string_agg(p.proname, ' ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and not p.prosecdef and (regexp_replace(p.prosrc, chr(39) || '[^' || chr(39) || ']*' || chr(39), '', 'g') ~* '\mbookings\M' or regexp_replace(p.prosrc, chr(39) || '[^' || chr(39) || ']*' || chr(39), '', 'g') ~* '\mpayments\M');") $(q "select count(*) from pg_proc c join pg_namespace n on n.oid = c.pronamespace where n.nspname = 'public' and not c.prosecdef and (c.prosrc ~ 'expire_stale_holds\(' or c.prosrc ~ 'move_price_plan\(') and c.proname not in ('expire_stale_holds','move_price_plan');")" \
  "^expire_stale_holds move_price_plan 0$"

[ $status = 0 ] && echo "M1: all checks passed" || echo "M1: FAILURES"
exit $status
