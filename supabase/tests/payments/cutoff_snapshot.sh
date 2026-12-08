#!/usr/bin/env bash
# 0127 (finding F1): a club RAISING its cancellation cutoff never applies to a booking already made. The rule applied is
# least(recorded at booking, club's current): the more favourable of the two at the moment of cancellation. A reduction
# helps while it is in force; it is not retained if the club raises the cutoff again (L4c).
# On a scratch copy of courtbook_test; applies 0127 if the copy predates it. LOCAL and CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/cutoff_snapshot.sh
#   CONTROL=norecord  recording removed (today's behaviour): K1 K3 K5 K7 K8 L1 L3 L4 L5b L6 L7 L10 L12 must FAIL
#   (L2, L8, L9, L9b, L13, L14, L15 pass either way: they prove 0127 changes nothing it should not)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_cutoff_snapshot
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_cutoff_snapshot" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
# this branch's 0127, whatever courtbook_test was built from (re-applying is harmless: K11)
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f supabase/migrations/0127_booking_cutoff_snapshot.sql >/dev/null || exit 2
status=0; n=0
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }
has() { n=$((n + 1)); if echo "$2" | grep -q -- "$3"; then echo "ok   $1"; else echo "FAIL $1: wanted '$3' in [$2]"; status=1; fi; }
U() { printf 'e4000000-0000-4000-8000-%012d' "$1"; }
as() { q "set role authenticated; select set_config('request.jwt.claim.sub', '$1', false); $2" | grep -v '^e4000000' ; }
svc() { q "set role service_role; $1"; }
CLUB=$(q "select id from clubs where slug = 'batroun'")
q "insert into auth.users (id, phone) select ('e4000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '+9617665000' || lpad(n::text, 2, '0') from generate_series(1, 9) n" >/dev/null
q "update profiles set name = 'zz k', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'e4000000-%'" >/dev/null
q "insert into club_staff (club_id, profile_id) values ('$CLUB', '$(U 9)')" >/dev/null
q "insert into courts (id, club_id, name, sport, sort) select ('e4000000-0000-4000-8000-0000000000c' || n)::uuid, '$CLUB', 'zz-k-' || n, 'padel', 990 + n from generate_series(1, 5) n" >/dev/null
q "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select '$CLUB', ('e4000000-0000-4000-8000-0000000000c' || n)::uuid, 127, '00:00', '23:59', 25, 'test' from generate_series(1, 5) n" >/dev/null
q "update clubs set payment_mode = 'simulated', cancel_cutoff_hours = 6, max_upcoming_bookings = 20 where id = '$CLUB'" >/dev/null
at() { echo "((current_date + 2)::timestamp + '$1'::time) at time zone 'Asia/Beirut'"; }
# paid <player> <court n> <hh:mm> -> booking id (simulated online court + fee, paid)
paid() { local h; h=$(as "$(U $1)" "select booking_id || '|' || payment_id || '|' || total_usd from t_hold_slot('$CLUB', 'e4000000-0000-4000-8000-0000000000c$2', $(at $3), $(at $3) + interval '1 hour', gen_random_uuid())" | tail -1)
  svc "select confirm_payment('$(echo "$h" | cut -d'|' -f2)', 'ref-$1', $(echo "$h" | cut -d'|' -f3))" >/dev/null; echo "$h" | cut -d'|' -f1; }
pay() { q "select status from payments where booking_id = '$1'"; }

B1=$(paid 1 1 10:00); B2=$(paid 2 1 12:00); B5=$(paid 5 3 10:00)
expect "K0 setup: two paid online bookings about 2 days away" "$(pay "$B1")/$(pay "$B2")" "paid/paid"
expect "K1a the cutoff in force is recorded on the booking" "$(q "select cancel_cutoff_hours from bookings where id = '$B1'")" "6"
norecord() { if [ "${CONTROL:-}" = norecord ]; then q "update bookings set cancel_cutoff_hours = null, cancel_cutoff_source = null; drop trigger if exists bookings_record_cutoff on bookings" >/dev/null; echo "CONTROL norecord: recording removed"; fi; }
norecord
q "update clubs set cancel_cutoff_hours = 1000 where id = '$CLUB'" >/dev/null           # the club raises its cutoff
as "$(U 1)" "select cancel_booking('$B1')" >/dev/null
expect "K1 raised after booking: the player cancels in time under the rule they booked with -> owed back" "$(pay "$B1")" "refund_due"
B3=$(paid 3 2 10:00)
as "$(U 3)" "select cancel_booking('$B3')" >/dev/null
expect "K2 booked after the raise: the new rule applies -> kept" "$(pay "$B3")" "paid"
expect "K3 what the server returns to the player is the rule that will be applied (least)" "$(as "$(U 2)" "select club_cancel_cutoff_hours from my_booking('$B2')" | tail -1)" "6"
q "update clubs set cancel_cutoff_hours = 0 where id = '$CLUB'" >/dev/null               # then lowers it below the original
B4=$(paid 4 2 12:00); q "update clubs set cancel_cutoff_hours = 1000 where id = '$CLUB'" >/dev/null; q "update clubs set cancel_cutoff_hours = 0 where id = '$CLUB'" >/dev/null
as "$(U 2)" "select cancel_booking('$B2')" >/dev/null
expect "K4 lowered after booking: the lower (current) cutoff helps the player -> owed back" "$(pay "$B2")" "refund_due"
q "update clubs set cancel_cutoff_hours = 1000 where id = '$CLUB'" >/dev/null
as "$(U 9)" "select club_cancel_booking('$B5', false)" >/dev/null
expect "K5 desk cancels a booking at the player's request after a raise: rule at booking applies -> owed back" "$(pay "$B5")" "refund_due"
B6=$(paid 6 4 10:00)
as "$(U 9)" "select club_cancel_booking('$B6', true)" >/dev/null
expect "K6 club-caused is owed back whatever the cutoff (unchanged)" "$(pay "$B6")" "refund_due"
expect "K7 a moved booking keeps its recorded cutoff" "$(as "$(U 9)" "select move_booking_priced('$B4', 'e4000000-0000-4000-8000-0000000000c5', $(at 16:00), $(at 16:00) + interval '1 hour', 25, 'e4000000-0000-4000-8000-0000000000c2', $(at 12:00), $(at 12:00) + interval '1 hour')" >/dev/null; q "select cancel_cutoff_hours from bookings where id = '$B4'")" "0"
q "update clubs set payment_mode = 'at_desk' where id = '$CLUB'" >/dev/null
W=$(as "$(U 9)" "select staff_book('$CLUB', 'e4000000-0000-4000-8000-0000000000c3', $(at 18:00), $(at 18:00) + interval '1 hour', 'zz', null)" | tail -1)
expect "K8 every insert path records it (desk walk-in)" "$(q "select cancel_cutoff_hours from bookings where id = '$W'")" "1000"
has "K9 an impossible recorded value is refused" "$(q "update bookings set cancel_cutoff_hours = 5000 where id = '$W'")" "bookings_cutoff_range"
has "K10 players cannot write it (no column update grant)" "$(as "$(U 1)" "update bookings set cancel_cutoff_hours = 0 where id = '$B1'")" "permission denied"
expect "K11 re-applying 0127 is harmless" "$($PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0127_booking_cutoff_snapshot.sql >/dev/null 2>&1 && echo ok)" "ok"

echo "--- lifecycle (campaign §3): a booking that starts in about 9 hours, cancelled by the player unless stated"
q "update clubs set payment_mode = 'simulated', cancel_cutoff_hours = 6 where id = '$CLUB'" >/dev/null
q "insert into courts (club_id, name, sport, sort) select '$CLUB', 'zz-L-' || n, 'padel', 995 + n from generate_series(1, 17) n" >/dev/null
q "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select '$CLUB', id, 127, '00:00', '23:59', 25, 'L' from courts where name like 'zz-L-%'" >/dev/null
LC() { q "select id from courts where name = 'zz-L-$1'"; }
norecord
setcut() { q "update clubs set cancel_cutoff_hours = $1 where id = '$CLUB'" >/dev/null; }
# Lpaid <player n> <court n> -> a paid simulated booking on that court, two days ahead (recorded with the club's cutoff now)
Lpaid() { local h; h=$(as "$(U $1)" "select booking_id || '|' || payment_id || '|' || total_usd from t_hold_slot('$CLUB', '$(LC $2)', $(at 09:00), $(at 09:00) + interval '1 hour', gen_random_uuid())" | tail -1)
  svc "select confirm_payment('$(echo "$h" | cut -d'|' -f2)', 'ref-L$2', $(echo "$h" | cut -d'|' -f3))" >/dev/null; echo "$h" | cut -d'|' -f1; }
in9() { q "alter table bookings disable trigger user; update bookings set start_at = now() + interval '$2', end_at = now() + interval '$2' + interval '1 hour' where id = '$1'; alter table bookings enable trigger user;" >/dev/null; }
cancel() { as "$(U $1)" "select cancel_booking('$2')" | grep -o 'ERROR.*' ; }

L1=$(Lpaid 1 1); in9 $L1 '9 hours'; setcut 12; cancel 1 $L1
expect "L1 6 h -> 12 h after booking; cancelled 9 h before: owed back (the 6 h it was booked under)" "$(pay "$L1")" "refund_due"
setcut 12; L2=$(Lpaid 2 2); in9 $L2 '9 hours'; setcut 6; cancel 2 $L2
expect "L2 12 h -> 6 h after booking; cancelled 9 h before: owed back (the lower current rule helps)" "$(pay "$L2")" "refund_due"
setcut 6; L3=$(Lpaid 3 3); in9 $L3 '9 hours'; setcut 12; setcut 24; setcut 3; setcut 12; cancel 3 $L3
expect "L3 repeated changes 6 -> 12 -> 24 -> 3 -> 12; cancelled 9 h before: owed back (never worse than 6)" "$(pay "$L3")" "refund_due"
setcut 6; L4=$(Lpaid 4 4); in9 $L4 '9 hours'; setcut 24; setcut 6; setcut 24; cancel 4 $L4
expect "L4 changed and restored, then changed again (6 -> 24 -> 6 -> 24): owed back" "$(pay "$L4")" "refund_due"
setcut 24; L4b=$(Lpaid 4 5); in9 $L4b '9 hours'; setcut 6; cancel 4 $L4b
expect "L4b booked while 24 h, restored to 6 h, cancelled 9 h before: owed back (least)" "$(pay "$L4b")" "refund_due"
# review §3 (7 Dec): least(recorded, current) is the more favourable of the two NOW; an intermediate reduction is not
# kept. Booked under 24 h, lowered to 6 h, then raised to 12 h: cancelled 9 h before -> 12 h applies -> kept
setcut 24; L4c=$(Lpaid 4 17); in9 $L4c '9 hours'; setcut 6; setcut 12; cancel 4 $L4c
expect "L4c booked under 24 h, lowered to 6 h, raised to 12 h, cancelled 9 h before: kept (12 h applies; the 6 h in between is not retained)" "$(pay "$L4c")" "paid"
expect "L4d ... and the player was shown that 12 h, not 6 h" "$(as "$(U 4)" "select club_cancel_cutoff_hours from my_booking('$L4c')" | tail -1)" "12"
# before 0127: a row without a record (as every row was before the migration), then 0127 applied
setcut 6; L5=$(Lpaid 5 6); in9 $L5 '9 hours'
q "update bookings set cancel_cutoff_hours = null, cancel_cutoff_source = null where id = '$L5'" >/dev/null
expect "L5 a booking made before 0127 (no record): today's rule = the club's current value; nothing invented" "$(q "select coalesce(cancel_cutoff_hours::text, 'none') from bookings where id = '$L5'")/$(as "$(U 5)" "select club_cancel_cutoff_hours from my_booking('$L5')" | tail -1)" "none/6"
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f supabase/migrations/0127_booking_cutoff_snapshot.sql >/dev/null
expect "L5a 0127 applied: the old booking gets the club's value at that moment, marked 'migration' (not 'booking')" "$(q "select cancel_cutoff_hours || ' ' || cancel_cutoff_source from bookings where id = '$L5'")" "6 migration"
norecord
setcut 12; cancel 5 $L5
expect "L5b from the migration on, an increase no longer applies to it: owed back" "$(pay "$L5")" "refund_due"
setcut 6; L6=$(Lpaid 6 7)
expect "L6 a booking made after 0127 is marked 'booking'" "$(q "select cancel_cutoff_hours || ' ' || cancel_cutoff_source from bookings where id = '$L6'")" "6 booking"
in9 $L6 '9 hours'; setcut 12
S6=$(q "select court_id || '|' || start_at || '|' || end_at from bookings where id = '$L6'")
mv=$(as "$(U 9)" "select move_booking_priced('$L6', '$(LC 8)', $(at 14:00), $(at 14:00) + interval '1 hour', 25, '$(echo $S6 | cut -d'|' -f1)', '$(echo $S6 | cut -d'|' -f2)', '$(echo $S6 | cut -d'|' -f3)')" | grep -c ERROR)
in9 $L6 '9 hours'; cancel 6 $L6
expect "L7 moved by the club after a raise, then cancelled 9 h before: keeps 6 h -> owed back" "$mv $(q "select cancel_cutoff_hours from bookings where id = '$L6'") $(pay "$L6")" "0 6 refund_due"
# the boundary, decided inside ONE transaction (so now() is the same for the start and for the cancellation)
setcut 6; L8=$(Lpaid 7 9); L8b=$(Lpaid 7 10)
at_edge() { q "alter table bookings disable trigger user; update bookings set start_at = now() + interval '$2', end_at = now() + interval '$2' + interval '1 hour' where id = '$1'; alter table bookings enable trigger user;
  set local role authenticated; select set_config('request.jwt.claim.sub', '$(U 7)', true); select cancel_booking('$1');" | grep -o 'ERROR.*'; }
at_edge $L8 '6 hours'; at_edge $L8b '6 hours 1 second'
expect "L8 cancelled exactly at the boundary (start - 6 h = now): kept; one second before it: owed back (unchanged: strictly before)" "$(pay "$L8") $(pay "$L8b")" "paid refund_due"
# concurrent: the club raises its cutoff while the cancellation runs (and the other order)
setcut 6; L9=$(Lpaid 8 11); in9 $L9 '9 hours'
( q "begin; update clubs set cancel_cutoff_hours = 24 where id = '$CLUB'; select pg_sleep(1.2); commit;" >/dev/null ) & sleep 0.3
cancel 8 $L9; wait
expect "L9 cancelled while a raise is being committed: owed back (6 h either way)" "$(pay "$L9")" "refund_due"
setcut 6; L9b=$(Lpaid 8 12); in9 $L9b '9 hours'
( cancel 8 $L9b ) & sleep 0.05; setcut 24; wait
expect "L9b raise committed during the cancellation: owed back" "$(pay "$L9b")" "refund_due"
# staff cancellation at the player's request after a raise, and club-caused
setcut 6; L10=$(Lpaid 1 13); in9 $L10 '9 hours'; setcut 12
as "$(U 9)" "select club_cancel_booking('$L10', false)" >/dev/null
expect "L10 the desk cancels at the player's request after a raise: owed back" "$(pay "$L10")" "refund_due"
# pay-at-the-club and zero-value: no MatchSlot money; the terms shown are still the enforced ones
q "update clubs set payment_mode = 'at_desk', cancel_cutoff_hours = 6 where id = '$CLUB'" >/dev/null
L12=$(as "$(U 2)" "select booking_id from t_book_at_desk('$(LC 14)', $(at 09:00), $(at 09:00) + interval '1 hour', gen_random_uuid())" | tail -1); setcut 12
expect "L12 pay at the club: no payment row; the player is shown the enforced 6 h" "$(q "select count(*) from payments where booking_id = '$L12'") $(as "$(U 2)" "select club_cancel_cutoff_hours from my_booking('$L12')" | tail -1) $(cancel 2 $L12 | wc -l)" "0 6 0"
q "update price_rules set price_usd = 0 where court_id = '$(LC 15)'; update clubs set payment_mode = 'simulated', cancel_cutoff_hours = 6, service_fee_usd = 0 where id = '$CLUB'" >/dev/null
L13=$(as "$(U 3)" "select booking_id || '|' || payment_id || '|' || total_usd from t_hold_slot('$CLUB', '$(LC 15)', $(at 09:00), $(at 09:00) + interval '1 hour', gen_random_uuid())" | tail -1)
expect "L13 a zero-value booking (a hold awaiting its \$0 confirmation): cancelling it works, nothing to settle" "$(echo "$L13" | cut -d'|' -f3) $(q "select status from bookings where id = '$(echo "$L13" | cut -d'|' -f1)'") $(cancel 3 "$(echo "$L13" | cut -d'|' -f1)" | wc -l) $(q "select status from bookings where id = '$(echo "$L13" | cut -d'|' -f1)'")" "0.00 pending 0 cancelled"
q "update clubs set service_fee_usd = 1 where id = '$CLUB'" >/dev/null
# no new refund policy: the fee-only rule (D1: the player's own cancellation keeps the fee) is untouched by 0127
q "update clubs set payment_mode = 'fee_online', is_demo = true, cancel_cutoff_hours = 6 where id = '$CLUB'" >/dev/null
F=$(as "$(U 4)" "select booking_id || '|' || payment_id || '|' || fee_usd from t_hold_slot('$CLUB', '$(LC 16)', $(at 09:00), $(at 09:00) + interval '1 hour', gen_random_uuid())" | tail -1)
FA=$(as "$(U 4)" "select attempt_id from start_payment_attempt('$(echo "$F" | cut -d'|' -f2)', gen_random_uuid())" | tail -1)
svc "select record_attempt_result('$FA', 'succeeded', 'ref-F', $(echo "$F" | cut -d'|' -f3), 'USD')" >/dev/null
FB=$(echo "$F" | cut -d'|' -f1); in9 $FB '9 hours'; setcut 12; cancel 4 $FB
expect "L14 fee paid online, court at the club: the player's own cancellation still keeps the fee (no new refund rule)" "$(pay "$FB")" "paid"
# late payment: the fee hold is released (cancelled), then the provider reports success: owed back whatever the cutoff
q "update clubs set payment_mode = 'fee_online', cancel_cutoff_hours = 6 where id = '$CLUB'" >/dev/null
H=$(as "$(U 5)" "select booking_id || '|' || payment_id || '|' || fee_usd from t_hold_slot('$CLUB', '$(LC 1)', $(at 15:00), $(at 15:00) + interval '1 hour', gen_random_uuid())" | tail -1)
HA=$(as "$(U 5)" "select attempt_id from start_payment_attempt('$(echo "$H" | cut -d'|' -f2)', gen_random_uuid())" | tail -1)
cancel 5 "$(echo "$H" | cut -d'|' -f1)" >/dev/null; setcut 1000
svc "select record_attempt_result('$HA', 'succeeded', 'ref-H', $(echo "$H" | cut -d'|' -f3), 'USD')" >/dev/null
expect "L15 a fee that succeeds after the hold was released: booking stays cancelled, the fee is owed back (cutoff plays no part)" \
  "$(q "select status from bookings where id = '$(echo "$H" | cut -d'|' -f1)'") $(q "select coalesce(string_agg(disposition, ','), 'none') from fee_charges where payment_id = '$(echo "$H" | cut -d'|' -f2)'")" "cancelled refund_due"
echo "$n checks, status $status"
exit $status
