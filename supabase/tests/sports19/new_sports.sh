#!/usr/bin/env bash
# M19 (Paul, 27 Dec): four activities added through the EXISTING admin catalogue (no migration, no build):
# personal_training, skiing, swimming, yoga. Local rehearsal on a scratch copy of club090 + 0154..0174 (S17 state).
#   N1 only an admin can add or activate a sport; the admin's insert starts inactive (as /admin/sports does)
#   N2 while inactive: players, coaches, offerings, lessons, courts and games refuse it (sport_inactive)
#   N3 active: a player picks yoga and swimming and sets a level
#   N4 a coach teaches personal training, yoga and skiing; offerings saved; lessons at a place that is NOT a club
#      (place text) need no court and no club approval
#   N5 a lesson at a club still needs that club's approval (S17 rule unchanged): refused, then allowed after approval
#   N6 a player asks for a personal-training lesson (request_lesson, no club)
#   N7 swimming: a club's staff add pool lanes as courts; the free-times list offers them; the exclusion constraint
#      refuses two bookings on one lane at once (booking safety is per court, whatever the sport)
#   N8 deactivate yoga: existing choices, offerings, lessons and names stay readable; new choices, offerings and
#      lessons are refused; the row cannot be deleted while in use
#   PSQL="sudo -u postgres psql" bash supabase/tests/sports19/new_sports.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=sports19; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-4]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/s19.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/s19.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
claims() { echo "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@s19.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"07:00","end":"22:00"},{"weekday":1,"start":"07:00","end":"22:00"},{"weekday":2,"start":"07:00","end":"22:00"},{"weekday":3,"start":"07:00","end":"22:00"},{"weekday":4,"start":"07:00","end":"22:00"},{"weekday":5,"start":"07:00","end":"22:00"},{"weekday":6,"start":"07:00","end":"22:00"}]'
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
K1=$(db "select id from clubs where active and fixture_retired_at is null order by name limit 1")
NEW="('personal_training', 'Personal training', 'التدريب الشخصي'), ('skiing', 'Skiing', 'التزلج'), ('swimming', 'Swimming', 'السباحة'), ('yoga', 'Yoga', 'اليوغا')"

# N1
ADM=$(mk admin19); db "update profiles set roles = array_append(roles, 'admin') where id = '$ADM'" >/dev/null
P=$(mk player19)
R0=$(as "$P" "insert into sports (code, name_en, name_ar, active) values ('yoga', 'Yoga', 'اليوغا', false)")
R1=$(as "$ADM" "insert into sports (code, name_en, name_ar, active) values $(echo "$NEW" | sed "s/')/', false)/g") returning code" )
ok "N1 a player cannot add a sport; the admin adds the four, inactive" "$(echo "$R0" | grep -qi 'row-level security\|permission' && [ "$(db "select count(*) from sports where code in ('personal_training','skiing','swimming','yoga') and not active")" = 4 ] && echo yes)" "$R0 | $R1"

# N2 inactive everywhere
read -r CU C <<<"$(U=$(mk coach19); echo "$U $(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$U', '{padel}', '{beginner}', 25, now(), true) returning id")")"
as "$CU" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null
A=$(as "$P" "update profiles set sports = array['yoga']::sport[] where id = auth.uid()")
B=$(as "$CU" "update coaches set sports = array['padel','yoga']::sport[] where profile_id = auth.uid()")
B2=$(as "$CU" "select save_coach_offering(null, 'individual', 'yoga', 60, 30, 1)")
ok "N2 while inactive: a player's choice, a coach's sport and an offering are refused" "$(echo "$A" | grep -q sport_inactive && echo "$B" | grep -q sport_inactive && echo "$B2" | grep -qE 'sport_inactive|coach_sport_unknown' && echo yes)" "$A | $B | $B2"

# activate (what the admin's "Activate" does)
as "$ADM" "update sports set active = true where code in ('personal_training','skiing','swimming','yoga')" >/dev/null
ok "N1b the admin activates them: 12 active (11 sports + Other)" "$( [ "$(db "select count(*) from sports where active")" = 12 ] && echo yes)" "$(db "select string_agg(code, ',' order by code) from sports where active")"

# N3
A=$(as "$P" "update profiles set sports = array['yoga','swimming']::sport[] where id = auth.uid()")
L=$(as "$P" "select set_player_level('yoga', 3)")
ok "N3 a player picks yoga and swimming and sets a yoga level" "$( [ "$(db "select sports::text from profiles where id = '$P'")" = "{yoga,swimming}" ] && [ "$(db "select count(*) from player_levels where profile_id = '$P' and sport = 'yoga'")" = 1 ] && echo yes)" "$A | $L"

# N4 coach: three activities, offerings, lessons away from any club
as "$CU" "update coaches set sports = array['personal_training','yoga','skiing']::sport[] where profile_id = auth.uid()" >/dev/null
O1=$(as "$CU" "select save_coach_offering(null, 'individual', 'personal_training', 60, 40, 1)")
O2=$(as "$CU" "select save_coach_offering(null, 'group', 'yoga', 60, 15, 8)")
O3=$(as "$CU" "select save_coach_offering(null, 'individual', 'skiing', 120, 80, 1)")
CL=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P', 'player19') returning id")
L1=$(as "$CU" "select create_lesson('individual', 'skiing', $(at 5 '10:00'), 120, 1, null, 'Mzaar slopes, meeting point at the lift', null, array['$CL']::uuid[], 80, null)")
L2=$(as "$CU" "select create_lesson('group', 'yoga', $(at 6 '08:00'), 60, 8, null, 'Batroun beach', null, array['$CL']::uuid[], 15, null)")
ok "N4 offerings for the three activities; ski and yoga lessons at a place that is not a club: no court, no club approval" \
  "$(echo "$O1$O2$O3" | grep -qiE 'error|exception' || { echo "$L1$L2" | grep -qE '^[0-9a-f-]{36}' && [ "$(db "select count(*) from lessons where coach_id = '$C' and place_club_id is null and booking_id is null")" = 2 ] && echo yes; })" "$O1 | $O2 | $O3 | $L1 | $L2"

# N5 at a club: approval still required (S17)
L3=$(as "$CU" "select create_lesson('individual', 'personal_training', $(at 7 '09:00'), 60, 1, '$K1', null, null, array['$CL']::uuid[], 40, null)")
db "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K1', 'approved')" >/dev/null
L4=$(as "$CU" "select create_lesson('individual', 'personal_training', $(at 7 '11:00'), 60, 1, '$K1', null, null, array['$CL']::uuid[], 40, null)")
ok "N5 personal training at a club: refused before the club approves the coach, allowed after (S17 unchanged)" "$(echo "$L3" | grep -q coach_not_approved && echo "$L4" | grep -qE '^[0-9a-f-]{36}' && echo yes)" "$L3 | $L4"

# N6 a player's request for personal training, no club
OF=$(db "select id from coach_offerings where coach_id = '$C' and sport = 'personal_training'")
RQ=$(as "$P" "select request_lesson('$C', '$OF', $(at 8 '18:00'), null, 'home gym', gen_random_uuid())::text")
ok "N6 a player requests a personal-training lesson with no club" "$( [ "$(db "select count(*) from lesson_requests where player_id = '$P' and status = 'pending'")" = 1 ] && echo yes)" "$RQ"

# N7 swimming lanes at a club
db "insert into courts (club_id, name, sport, active, sort) values ('$K1', 'Pool lane 1', 'swimming', true, 90), ('$K1', 'Pool lane 2', 'swimming', true, 91)" >/dev/null
SL=$(db "select count(distinct court_id) from club_day_slots(current_date + 3, 'swimming') where club_id = '$K1'")
LANE=$(db "select id from courts where club_id = '$K1' and name = 'Pool lane 1'")
db "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, created_by) values ('$K1', '$LANE', $(at 3 '10:00'), $(at 3 '11:00'), 'confirmed', 'staff', 'Swim (test)', '$ADM')" >/dev/null
X=$(db "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, created_by) values ('$K1', '$LANE', $(at 3 '10:30'), $(at 3 '11:30'), 'confirmed', 'staff', 'Swim 2 (test)', '$ADM')")
ok "N7 swimming: pool lanes as courts appear in the free-times list; a second booking on one lane at once is refused" "$( [ "$SL" = 2 ] && echo "$X" | grep -qi 'exclusion\|conflict\|overlap\|slot' && echo yes)" "lanes=$SL | $X"

# N8 deactivate yoga
as "$ADM" "update sports set active = false where code = 'yoga'" >/dev/null
E1=$(as "$P" "update profiles set name = 'player19b' where id = auth.uid()")      # keeps yoga: allowed
P2=$(mk player19c); E2=$(as "$P2" "update profiles set sports = array['yoga']::sport[] where id = auth.uid()")
E3=$(as "$CU" "select save_coach_offering(null, 'group', 'yoga', 90, 20, 8)")
E4=$(as "$CU" "select create_lesson('group', 'yoga', $(at 9 '08:00'), 60, 8, null, 'Batroun beach', null, array['$CL']::uuid[], 15, null)")
E5=$(as "$ADM" "delete from sports where code = 'yoga'")
NM=$(db "select name_en || '/' || name_ar from sports where code = 'yoga'")
ok "N8 deactivated yoga: the existing choice, lesson and name stay; a new choice, offering or lesson is refused; it cannot be deleted while used" \
  "$( [ "$(db "select sports::text from profiles where id = '$P'")" = "{yoga,swimming}" ] && echo "$E2" | grep -q sport_inactive && echo "$E3" | grep -qE 'sport_inactive|coach_sport_unknown' && echo "$E4" | grep -qE 'sport_inactive|coach_sport_unknown' && echo "$E5" | grep -qiE 'in_use|foreign key|violates' && [ "$(db "select count(*) from lessons where sport = 'yoga'")" -ge 1 ] && [ "$NM" = "Yoga/اليوغا" ] && echo yes)" "$E1 | $E2 | $E3 | $E4 | $E5 | $NM"

# info: games for an activity (no rule restricts which sports offer games)
G=$(as "$P" "select post_match('$K1', 'swimming', $(at 4 '18:00'), $(at 4 '19:00'), null, null, 2, 'test', null)::text")
echo "info a game for swimming at a club: ${G:0:80}"
echo "new sports rehearsal (M19): $pass passed, $fail failed"
[ $fail = 0 ]
