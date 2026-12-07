#!/usr/bin/env bash
# 0127 (finding F1): a later change of a club's cancellation cutoff can only help a player who has already booked.
# On a scratch copy of courtbook_test; applies 0127 if the copy predates it. LOCAL and CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/cutoff_snapshot.sh      CONTROL=norecord: must fail K1, K5
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_cutoff_snapshot
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_cutoff_snapshot" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
[ "$(q "select to_regproc('bookings_record_cutoff') is not null")" = t ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0127_booking_cutoff_snapshot.sql >/dev/null || exit 2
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
paid() { local h; h=$(as "$(U $1)" "select booking_id || '|' || payment_id || '|' || total_usd from hold_slot('$CLUB', 'e4000000-0000-4000-8000-0000000000c$2', $(at $3), $(at $3) + interval '1 hour', gen_random_uuid())" | tail -1)
  svc "select confirm_payment('$(echo "$h" | cut -d'|' -f2)', 'ref-$1', $(echo "$h" | cut -d'|' -f3))" >/dev/null; echo "$h" | cut -d'|' -f1; }
pay() { q "select status from payments where booking_id = '$1'"; }

B1=$(paid 1 1 10:00); B2=$(paid 2 1 12:00); B5=$(paid 5 3 10:00)
expect "K0 setup: two paid online bookings about 2 days away" "$(pay "$B1")/$(pay "$B2")" "paid/paid"
expect "K1a the cutoff in force is recorded on the booking" "$(q "select cancel_cutoff_hours from bookings where id = '$B1'")" "6"
if [ "${CONTROL:-}" = norecord ]; then q "update bookings set cancel_cutoff_hours = null; drop trigger bookings_record_cutoff on bookings" >/dev/null; echo "CONTROL norecord: recording removed"; fi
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
echo "$n checks, status $status"
exit $status
