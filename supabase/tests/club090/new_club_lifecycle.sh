#!/usr/bin/env bash
# WS3 + WS4 (16 Dec night): a club that arrives through self-service registration, from approval to publication, run
# through the real functions: missing set-up, who may configure it (owner, manager), who may not (reception, another
# club's owner, a player), owner-only steps (publish, hide, roles), publish / hide / republish as players see it; then
# the contract of an existing booking while the club changes its price, grid, durations, opening hours and notice.
# LOCAL ONLY: a scratch copy of courtbook_test (all migrations).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/new_club_lifecycle.sh
# CONTROL=manager_publish: club_set_published lets a manager (rank 2) publish -> L5 must fail.
# CONTROL=silent_hours: club_set_hours applies hours that leave bookings outside without the acknowledgement -> R4 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=new_club_life_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = manager_publish ] && mutate_fn $T 'club_set_published(uuid,boolean,text)' 'or club_rank(p_club) < 3 then' 'or club_rank(p_club) < 2 then'
[ "${CONTROL:-}" = silent_hours ] && mutate_fn $T 'club_set_hours(uuid,jsonb,jsonb,boolean,integer)' 'if n <> coalesce(p_ack_bookings, 0) then' 'if false then'
mutation_required
as() { $PSQL -X -At -q -v VERBOSITY=terse -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
anon() { $PSQL -X -At -q -d $T -c "set role anon" -c "$1" 2>&1 | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
refused() { echo "$1" | grep -qE 'forbidden|not_found|permission denied|row-level security|violates row-level'; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
rev() { db "select revision from club_applications where id = '$1'"; }
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@life.test', now()) returning id")
       db "update profiles set name = '$1', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
OWN=$(mk owner); MAN=$(mk manager); REC=$(mk reception); XO=$(mk other_owner); PL=$(mk player); PL2=$(mk player2); ADM=$(mk admin)
db "update profiles set roles = '{player,admin}' where id = '$ADM'" >/dev/null
TOWN=$(db "select id from towns limit 1")

# L1 registration and approval (the real functions, as in production)
A=$(jget "$(as "$OWN" "select club_application_save(null, 1, '{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Lifecycle Courts\",\"sports\":[\"padel\"]}'::jsonb)")" id)
as "$OWN" "select club_application_save('$A', 2, '{\"revision\":$(rev "$A"),\"town_id\":\"$TOWN\",\"address\":\"Port road\",\"lat\":\"34.25\",\"lng\":\"35.66\",\"phone\":\"+961 6 555 555\"}'::jsonb)" >/dev/null
as "$OWN" "select club_application_save('$A', 3, '{\"revision\":$(rev "$A"),\"applicant_name\":\"Owner\",\"applicant_phone\":\"+961 3 555 555\",\"relationship\":\"owner\",\"verification_method\":\"club_phone_callback\",\"evidence\":\"landline\",\"declaration\":true}'::jsonb)" >/dev/null
as "$OWN" "select club_application_submit('$A', $(rev "$A"))" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$A', 'approve', 'called the club landline', $(rev "$A"), 'club_phone_callback')")
C=$(db "select id from clubs where slug = '$(jget "$R" club_slug)'")
ok "L1 approved: the club exists, unpublished, owned by the applicant, invisible to players and visitors" \
   "$( [ -n "$C" ] && [ "$(db "select active from clubs where id = '$C'")" = f ] && [ "$(db "select role from club_staff where club_id = '$C' and profile_id = '$OWN'")" = owner ] \
       && [ "$(as "$PL" "select count(*) from clubs where id = '$C'")" = 0 ] && [ "$(anon "select count(*) from clubs where id = '$C'")" = 0 ] && echo yes)" "$R"
# staff of this club, and another club with its own owner (fixtures: the invitation flow has its own suites)
db "insert into club_staff (club_id, profile_id, role) values ('$C', '$MAN', 'manager'), ('$C', '$REC', 'receptionist')" >/dev/null
CB=$(db "insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, active, approved_at)
         values ('Other Courts', 'other-courts-life', 30, 6, '08:00', '23:00', 60, 120, true, now()) returning id")
db "insert into club_staff (club_id, profile_id, role) values ('$CB', '$XO', 'owner')" >/dev/null

# L2 missing set-up is named, and publishing is refused until it is done
BL=$(db "select coalesce(club_publish_blockers('$C'), 'none')"); R=$(as "$OWN" "select club_set_published('$C', true, null)")
ok "L2 not ready: publishing is refused (club_not_ready) and the missing steps are named" "$( [ "$BL" != none ] && has "$R" club_not_ready && [ "$(db "select active from clubs where id = '$C'")" = f ] && echo yes)" "$BL / $R"

# L3 the manager configures everything (hours and rules, location, courts, prices, facilities, contact)
S=$(as "$MAN" "select update_club_settings('$C', '08:00', '23:00', 30, 60, 120, 6, 10, 14, 'by the port', '$TOWN', 34.25, 35.66)")
CT=$(as "$MAN" "insert into courts (club_id, name, sport) values ('$C', 'Court 1', 'padel') returning id")
PR=$(as "$MAN" "select set_club_base_prices('$C', 20, '[]'::jsonb, true)")
VE=$(as "$MAN" "select set_club_venue('$C', 'Four courts by the sea', 'Gate on the left', 'Port road', true, true, false, true, false, true, true)")
CO=$(as "$MAN" "select set_club_contact('$C', '+961 6 555 555', 'club@life.test')")
ok "L3 a manager configures rules, location, a court, prices, facilities and contact" \
   "$( ! refused "$S$CT$PR$VE$CO" && [ -n "$CT" ] && [ "$(db "select has_parking::text || has_floodlights::text || coalesce(address, '') from clubs where id = '$C'")" = "truetruePort road" ] && echo yes)" "$S / $CT / $PR / $VE / $CO"
COURT=$(db "select id from courts where club_id = '$C'")
# L4 reception, another club's owner and a player configure nothing here
for who in REC XO PL; do eval "U=\$$who"
  r1=$(as "$U" "select update_club_settings('$C', '08:00', '23:00', 30, 60, 120, 6, 10, 14, 'x', '$TOWN', 34.25, 35.66)")
  r2=$(as "$U" "insert into courts (club_id, name, sport) values ('$C', 'Rogue $who', 'padel') returning id")
  r3=$(as "$U" "select set_club_base_prices('$C', 1, '[]'::jsonb, true)")
  r4=$(as "$U" "select set_club_venue('$C', 'x', 'x', 'x', false, false, false, false, false, false, false)")
  r5=$(as "$U" "select set_club_contact('$C', '+961 1 000 000', 'x@x.test')")
  r6=$(as "$U" "select club_set_published('$C', true, null)")
  eval "L4_$who=\"\$( refused \"\$r1\" && refused \"\$r2\" && refused \"\$r3\" && refused \"\$r4\" && refused \"\$r5\" && refused \"\$r6\" && echo yes)\""
  eval "L4G_$who=\"\$r1 | \$r2 | \$r3 | \$r4 | \$r5 | \$r6\""
done
SAME=$(db "select (select count(*) from courts where club_id = '$C') || '|' || coalesce(description, '') || '|' || coalesce(contact_phone, '') from clubs where id = '$C'")
ok "L4 reception, another club's owner and a player are refused every set-up step and publishing; nothing changed" \
   "$( [ "$L4_REC$L4_XO$L4_PL" = yesyesyes ] && [ "$SAME" = "1|Four courts by the sea|+961 6 555 555" ] && echo yes)" "REC: $L4G_REC // XO: $L4G_XO // PL: $L4G_PL // $SAME"

# L5 owner-only: the manager cannot publish, hide or change roles
BL=$(db "select coalesce(club_publish_blockers('$C'), 'none')")
r1=$(as "$MAN" "select club_set_published('$C', true, null)"); r2=$(as "$MAN" "select club_set_role('$C', '$REC', 'manager')")
ok "L5 ready ($BL blockers), but the manager cannot publish or promote reception: owner-only" \
   "$( [ "$BL" = none ] && refused "$r1" && refused "$r2" && [ "$(db "select active from clubs where id = '$C'")" = f ] && [ "$(db "select role from club_staff where club_id = '$C' and profile_id = '$REC'")" = receptionist ] && echo yes)" "$r1 / $r2"
# L6 publish, hide, republish, as players see it
r1=$(as "$OWN" "select club_set_published('$C', true, null)"); V1=$(as "$PL" "select count(*) from clubs where id = '$C'"); F1=$(db "select first_published_at from clubs where id = '$C'")
r2=$(as "$OWN" "select club_set_published('$C', false, '')"); r3=$(as "$OWN" "select club_set_published('$C', false, 'closed for resurfacing')"); V2=$(as "$PL" "select count(*) from clubs where id = '$C'")
r4=$(as "$OWN" "select club_set_published('$C', true, null)"); V3=$(anon "select count(*) from clubs where id = '$C'"); F2=$(db "select first_published_at from clubs where id = '$C'")
ok "L6 published (players see it), hidden only with a reason (players don't), republished (visitors see it); first publication date kept" \
   "$( [ "$V1$V2$V3" = 101 ] && has "$r2" reason_required && [ "$F1" = "$F2" ] && [ -n "$F1" ] && echo yes)" "$V1$V2$V3 / $r2 / $F1 / $F2"

# ---- WS4: an existing booking keeps its contract while the club changes its rules
D3=$(db "select (current_date + 3)::text")
t() { db "select to_char((('$D3'::date + time '$1') at time zone 'Asia/Beirut'), 'YYYY-MM-DD\"T\"HH24:MI:SSOF')"; }
# the route the apps use where the old one is closed (production after the rollout); the old one elsewhere. Same assertions.
if [ "$(db "select count(*) from app_settings where key = 'legacy_booking' and value = 'refused'")" = 1 ]; then
  book() { as "$1" "select coalesce(j->>'booking_id', j::text) from (select to_jsonb(r) j from reserve_quoted('$COURT', '$2'::timestamptz, '$2'::timestamptz + interval '$3', gen_random_uuid(), booking_quote('$COURT', '$2'::timestamptz, '$2'::timestamptz + interval '$3')) r) x"; }
else
  book() { as "$1" "select booking_id from book_at_desk('$COURT', '$2'::timestamptz, '$2'::timestamptz + interval '$3', gen_random_uuid())"; }
fi
B=$(book "$PL" "$(t 10:00)" "60 minutes")
SNAP() { db "select start_at || '|' || end_at || '|' || price_usd || '|' || cancel_cutoff_hours || '|' || status from bookings where id = '$B'"; }
S0=$(SNAP)
ok "R1 a player books 10:00-11:00 at the club's price (20) and 6 h notice" "$(echo "$S0" | grep -qE '\|20(\.0+)?\|6\|confirmed$' && echo yes)" "$B / $S0"
as "$OWN" "select set_club_base_prices('$C', 30, '[]'::jsonb, true)" >/dev/null
ok "R2 the price goes up to 30: the booking keeps 20" "$( [ "$(SNAP)" = "$S0" ] && echo yes)" "$(SNAP)"
as "$MAN" "select update_club_settings('$C', '08:00', '23:00', 60, 120, 180, 24, 10, 14, 'by the port', '$TOWN', 34.25, 35.66)" >/dev/null
N=$(book "$PL2" "$(t 14:00)" "60 minutes")
ok "R3 grid 30 -> 60 min, bookings 120-180 min, notice 24 h: the booking is unchanged (times, price, 6 h notice); a new 60-min booking is refused" \
   "$( [ "$(SNAP)" = "$S0" ] && has "$N" bad_duration && echo yes)" "$(SNAP) / $N"
WEEK='[{"isodow":1,"open":"12:00","close":"23:00"},{"isodow":2,"open":"12:00","close":"23:00"},{"isodow":3,"open":"12:00","close":"23:00"},{"isodow":4,"open":"12:00","close":"23:00"},{"isodow":5,"open":"12:00","close":"23:00"},{"isodow":6,"open":"12:00","close":"23:00"},{"isodow":7,"open":"12:00","close":"23:00"}]'
H1=$(as "$MAN" "select count(*) from club_set_hours('$C', '$WEEK'::jsonb, null, false, 0)")
H2=$(as "$MAN" "select count(*) from club_set_hours('$C', '$WEEK'::jsonb, null, false, 1)")
ok "R4 opening at 12:00 would leave the 10:00 booking outside: refused until acknowledged (bookings_outside_new_hours); then applied and the booking is kept" \
   "$(has "$H1" bookings_outside_new_hours && [ "$H2" = 1 ] && [ "$(SNAP)" = "$S0" ] && echo yes)" "$H1 / $H2 / $(SNAP)"
as "$PL" "select cancel_booking('$B')" >/dev/null
ok "R5 cancelled 3 days ahead: under its own 6 h notice nothing is owed (the club's 24 h does not apply to it)" \
   "$( [ "$(db "select status || '|' || cancel_owes from bookings where id = '$B'")" = "cancelled|false" ] && echo yes)" "$(db "select status, cancel_owes, cancel_cutoff_hours from bookings where id = '$B'")"
# slot release under the new rules: book 14:00-16:00, cancel, another player takes the same slot
B2=$(book "$PL" "$(t 14:00)" "120 minutes"); as "$PL" "select cancel_booking('$B2')" >/dev/null; B3=$(book "$PL2" "$(t 14:00)" "120 minutes")
ok "R6 a cancelled booking releases its slot: another player books the same court and time" \
   "$( [ -n "$B2" ] && [ "$(db "select status from bookings where id = '$B3'")" = confirmed ] && echo yes)" "$B2 / $B3"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "NEW CLUB LIFECYCLE: PASS" || { echo "NEW CLUB LIFECYCLE: FAIL"; exit 1; }
