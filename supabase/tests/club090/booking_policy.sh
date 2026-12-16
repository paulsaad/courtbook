#!/usr/bin/env bash
# Independent review (16 Dec): booking-policy verification for a club that came in through self-service registration.
# The club is applied for, approved, set up and published by its owner exactly as a real club would be; then the booking
# rules its page shows players (booking lengths, booking window, cancellation cut-off, payment at the club) are checked
# against what the database does. LOCAL ONLY: a scratch copy of courtbook_test (all migrations).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/booking_policy.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=booking_policy_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
# CONTROL=nobound: the 168 h ceiling removed -> P10 must fail. CONTROL=currentonly: the decision reads only the club's
# current notice (not the one recorded at booking) -> P7 must fail.
[ "${CONTROL:-}" = nobound ] && mutate_sql $T nobound "alter table clubs drop constraint clubs_cancel_cutoff_hours_max" "select not exists (select 1 from pg_constraint where conname = 'clubs_cancel_cutoff_hours_max')"
[ "${CONTROL:-}" = currentonly ] && mutate_fn $T booking_cancel_decision 'least(new.cancel_cutoff_hours, (select cancel_cutoff_hours from clubs where id = new.club_id))' '(select cancel_cutoff_hours from clubs where id = new.club_id)'
mutation_required
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
rev() { db "select revision from club_applications where id = '$1'"; }
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@policy.test', now()) returning id")
       db "update profiles set name = '$1', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
OWN=$(mk owner1); ADM=$(mk admin1); PL=$(mk player1); db "update profiles set roles = '{player,admin}' where id = '$ADM'" >/dev/null
TOWN=$(db "select id from towns limit 1")

# 1. the owner applies, MatchSlot approves (the club is created unpublished, the applicant owns it)
A=$(jget "$(as "$OWN" "select club_application_save(null, 1, '{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Policy Courts\",\"sports\":[\"padel\"]}'::jsonb)")" id)
as "$OWN" "select club_application_save('$A', 2, '{\"revision\":$(rev "$A"),\"town_id\":\"$TOWN\",\"address\":\"Port road\",\"lat\":\"34.25\",\"lng\":\"35.66\",\"phone\":\"+961 6 555 555\"}'::jsonb)" >/dev/null
as "$OWN" "select club_application_save('$A', 3, '{\"revision\":$(rev "$A"),\"applicant_name\":\"Owner One\",\"applicant_phone\":\"+961 3 555 555\",\"relationship\":\"owner\",\"verification_method\":\"club_phone_callback\",\"evidence\":\"number on the club sign\",\"declaration\":true}'::jsonb)" >/dev/null
as "$OWN" "select club_application_submit('$A', $(rev "$A"))" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$A', 'approve', 'called the club landline', $(rev "$A"), 'club_phone_callback')")
SLUG=$(jget "$R" club_slug); C=$(db "select id from clubs where slug = '$SLUG'")
ok "P0 the club came in through an application: approved, unpublished, the applicant its owner" "$( [ -n "$C" ] && [ "$(db "select active from clubs where id = '$C'")" = f ] && echo yes)" "$R"

# 2. the owner sets the booking rules: 30-minute grid, 60-120 min bookings, 14 days ahead; the cancellation notice stays
#    at the default, 6 h (Paul, 16 Dec: 6 h is the default; 168 h is only the ceiling)
D6=$(db "select cancel_cutoff_hours from clubs where id = '$C'")
ok "P0b a new club starts with the default 6 h free-cancellation notice" "$( [ "$D6" = 6 ] && echo yes)" "$D6"
R=$(as "$OWN" "select update_club_settings('$C', '00:00', '23:30', 30, 60, 120, 6, 10, 14, 'by the port', '$TOWN', 34.25, 35.66)")
as "$OWN" "insert into courts (club_id, name, sport) values ('$C', 'Court 1', 'padel')" >/dev/null
P=$(as "$OWN" "select set_club_base_prices('$C', 20, '[]'::jsonb, true)")
B=$(db "select coalesce(club_publish_blockers('$C'), 'none')")
R2=$(as "$OWN" "select club_set_published('$C', true, null)")
ok "P1 the owner configures the rules and publishes once every step is done" "$( [ "$B" = none ] && [ "$(db "select active from clubs where id = '$C'")" = t ] && echo yes)" "settings: $R / prices: $P / blockers: $B / publish: $R2"
COURT=$(db "select id from courts where club_id = '$C'")
ROW=$(db "select slot_minutes || '|' || min_booking_minutes || '|' || max_booking_minutes || '|' || cancel_cutoff_hours || '|' || booking_window_days || '|' || payment_mode from clubs where id = '$C'")
ok "P2 what the club page shows comes from the club row: 30-min grid, 60-120 min, 6 h, 14 days, pay at the club" "$( [ "$ROW" = "30|60|120|6|14|at_desk" ] && echo yes)" "$ROW"

# start times on the club's grid, in Beirut, inside 00:00-23:30
at() { db "select to_char(date_trunc('hour', now() + interval '$1') + case when extract(hour from (date_trunc('hour', now() + interval '$1')) at time zone 'Asia/Beirut') >= 22 then interval '3 hours' else interval '0' end, 'YYYY-MM-DD\"T\"HH24:MI:SSOF')"; }
book() { as "$PL" "select booking_id from book_at_desk('$COURT', '$1'::timestamptz, '$1'::timestamptz + interval '$2', gen_random_uuid())"; }
ahead() { db "select round(extract(epoch from (start_at - now())) / 3600, 1) from bookings where id = '$1'"; }
S=$(at "30 hours")
ok "P3 a booking shorter than the club's 60 minutes is refused" "$(has "$(book "$S" "30 minutes")" bad_duration && echo yes)" "$(book "$S" "30 minutes")"
ok "P4 a booking longer than the club's 120 minutes is refused" "$(has "$(book "$S" "150 minutes")" bad_duration && echo yes)" "$(book "$S" "150 minutes")"
FAR=$(at "20 days")
ok "P5 a booking beyond the club's 14-day window is refused" "$(R=$(book "$FAR" "60 minutes"); echo "$R" | grep -qiE 'window|too_far|outside' && echo yes)" "$(book "$FAR" "60 minutes")"
# Aux's functional cancellation case (localdbBookingPolicy, adopted): the notice goes from 6 h to 24 h; a booking made
# under 6 h and cancelled 7-23 h ahead owes nothing; one made under 24 h and cancelled as far ahead is late
B1=$(book "$(at "11 hours")" "60 minutes")
ok "P6 a booking inside the rules is accepted, paid at the club, with the 6 h notice recorded on it" \
   "$( [ "$(db "select cancel_cutoff_hours || '|' || status from bookings where id = '$B1'")" = "6|confirmed" ] && echo yes)" "$B1 / $(db "select cancel_cutoff_hours, status from bookings where id = '$B1'")"
as "$OWN" "select update_club_settings('$C', '00:00', '23:30', 30, 60, 120, 24, 10, 14, 'by the port', '$TOWN', 34.25, 35.66)" >/dev/null
H1=$(ahead "$B1"); as "$PL" "select cancel_booking('$B1')" >/dev/null
ok "P7 the owner moves the notice to 24 h: the earlier 6 h booking, cancelled ${H1} h ahead (7-23 h), owes nothing (the shorter notice applies)" \
   "$( [ "$(db "select status || '|' || cancel_owes from bookings where id = '$B1'")" = "cancelled|false" ] && echo yes)" "$(db "select status, cancel_owes, cancel_cutoff_hours from bookings where id = '$B1'")"
B2=$(book "$(at "12 hours")" "60 minutes"); H2=$(ahead "$B2"); as "$PL" "select cancel_booking('$B2')" >/dev/null
ok "P8 a booking made under the 24 h notice, cancelled ${H2} h ahead: late, the player owes it (as the page now says)" \
   "$( [ "$(db "select cancel_cutoff_hours || '|' || status || '|' || cancel_owes from bookings where id = '$B2'")" = "24|cancelled|true" ] && echo yes)" "$B2 / $(db "select cancel_cutoff_hours, status, cancel_owes from bookings where id = '$B2'")"
B3=$(book "$(at "13 hours")" "60 minutes")
as "$OWN" "select update_club_settings('$C', '00:00', '23:30', 30, 60, 120, 6, 10, 14, 'by the port', '$TOWN', 34.25, 35.66)" >/dev/null
H3=$(ahead "$B3"); as "$PL" "select cancel_booking('$B3')" >/dev/null
ok "P9 back to 6 h: an earlier 24 h booking, cancelled ${H3} h ahead, owes nothing (a more lenient notice benefits it)" \
   "$( [ "$(db "select status || '|' || cancel_owes from bookings where id = '$B3'")" = "cancelled|false" ] && echo yes)" "$(db "select status, cancel_owes, cancel_cutoff_hours from bookings where id = '$B3'")"
R=$(as "$PL" "select update_club_settings('$C', '00:00', '23:30', 30, 60, 120, 0, 10, 14, 'x', '$TOWN', 34.25, 35.66)")
R2=$($PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$OWN', false)" -c "select update_club_settings('$C', '00:00', '23:30', 30, 60, 120, 500, 10, 14, 'x', '$TOWN', 34.25, 35.66)" 2>&1 | grep -o 'clubs_cancel_cutoff_hours_max' | head -1)
ok "P10 only the club's managers change its rules, and only within bounds (a player is refused; a 500 h cut-off is refused)" \
   "$(has "$R" forbidden && has "$R2" clubs_cancel_cutoff_hours_max && [ "$(db "select cancel_cutoff_hours from clubs where id = '$C'")" = 6 ] && echo yes)" "$R / $R2 / cutoff now $(db "select cancel_cutoff_hours from clubs where id = '$C'")"

echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "BOOKING POLICY (self-registered club): PASS" || { echo "BOOKING POLICY (self-registered club): FAIL"; exit 1; }
