#!/usr/bin/env bash
# Stage s19, 0177 sport capabilities (Paul's M10–M14, 28 Dec; 29 Dec). Scratch copy of club090 + 0154..0176 (s18) + 0177.
#   A1 the eight existing sports keep courts, games, offerings, lessons and levels ('court', has_* all on)
#   A2 the four new activities arrive inactive with their configuration; refused everywhere until activated
#   A3 yoga (lessons, no levels): no court (sport_no_courts), no game (sport_no_games), no level (sport_no_levels), no
#      club application listing it; skiing takes a level;
#      offerings, lessons at a non-club place and players' requests work; a lesson at a club still needs approval
#   A4 swimming (lanes + lessons): lanes as courts, the free-times list offers them, one lane cannot be booked twice at
#      once; no game until an admin enables games, then a game works; a lesson at the club without reserving a lane
#   A5 a capability switched off later blocks only new rows: existing lanes, bookings, offerings and lessons stay
#   A6 races (lockstep): admin switch-off vs a new court, both orders: serialised, never a court for a switched-off sport
#   A7 only an admin can change the catalogue or read usage; usage counts are right; codes stay permanent
#   A8 deactivation keeps history readable; a sport in use cannot be deleted
#   PSQL="sudo -u postgres psql" PG_MODULE=<dir with pg> bash supabase/tests/activities/capabilities.sh  (CONTROL=nodraft)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=activities; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-6]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/act.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/act.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
claims() { echo "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@act.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"07:00","end":"22:00"},{"weekday":1,"start":"07:00","end":"22:00"},{"weekday":2,"start":"07:00","end":"22:00"},{"weekday":3,"start":"07:00","end":"22:00"},{"weekday":4,"start":"07:00","end":"22:00"},{"weekday":5,"start":"07:00","end":"22:00"},{"weekday":6,"start":"07:00","end":"22:00"}]'
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
K1=$(db "select id from clubs where active and fixture_retired_at is null order by name limit 1")
NEW="('personal_training', 'Personal training', 'التدريب الشخصي'), ('skiing', 'Skiing', 'التزلج'), ('swimming', 'Swimming', 'السباحة'), ('yoga', 'Yoga', 'اليوغا')"

DRAFT=supabase/migrations/0177_sport_capabilities.sql
if [ "${CONTROL:-}" != nodraft ]; then $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f $DRAFT >/dev/null 2>/tmp/act.err || { echo "draft did not apply"; grep -m3 ERROR /tmp/act.err; exit 2; }; fi
ADM=$(mk admin_act); db "update profiles set roles = array_append(roles, 'admin') where id = '$ADM'" >/dev/null
P=$(mk player_act)
newcoach() { local u c; u=$(mk "$1"); c=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$u', '{padel}', '{beginner}', 25, now(), true) returning id"); as "$u" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null; echo "$u $c"; }
lane() { db "insert into courts (club_id, name, sport, active, sort) values ('$K1', '$1', '$2', true, 90) returning id" ; }

if [ "${CONTROL:-}" = nodraft ]; then
  G=$(as "$P" "select post_match('$K1', 'padel', $(at 4 '18:00'), $(at 4 '19:00'), null, null, 2, 'ctl', null)::text")
  ok "CONTROL nodraft: no capability columns; games work as today" "$( [ "$(db "select count(*) from information_schema.columns where table_name = 'sports' and column_name = 'facility'")" = 0 ] && ! echo "$G" | grep -qiE 'error|sport_' && echo yes)" "$G"
  echo "activity capabilities CONTROL=nodraft: $pass passed, $fail failed"; [ $fail = 0 ]; exit
fi

# A1
read -r CU C <<<"$(newcoach coach_act)"
G1=$(as "$P" "select post_match('$K1', 'padel', $(at 4 '18:00'), $(at 4 '19:00'), null, null, 2, 'a1', null)::text")
O1=$(as "$CU" "select save_coach_offering(null, 'individual', 'padel', 60, 30, 1)::text")
L1=$(lane "Padel A1" padel)
LV=$(as "$P" "select set_player_level('padel', 2)::text")
ok "A1 the eight sports keep games, offerings, courts and levels" "$(echo "$G1$O1$L1$LV" | grep -qiE 'sport_no|error' || [ "$(db "select count(*) from sports where code in ('padel','tennis','football','basketball','volleyball','squash','badminton','other') and facility = 'court' and has_lessons and has_games and has_levels")" = 8 ] && echo yes)" "$G1 | $O1 | $L1 | $LV"

# A2
X1=$(as "$P" "update profiles set sports = array['yoga']::sport[] where id = auth.uid()")
X2=$(db "insert into courts (club_id, name, sport, active) values ('$K1', 'Lane X', 'swimming', true)")
ok "A2 the four arrive inactive with their configuration; refused until activated" \
  "$( [ "$(db "select string_agg(code || ':' || active || ':' || coalesce(facility, '-') || ':' || has_lessons || has_games || has_levels || ':' || icon, ' ' order by code) from sports where code in ('personal_training','skiing','swimming','yoga')")" = "personal_training:false:-:truefalsefalse:personal_training skiing:false:-:truefalsetrue:skiing swimming:false:lane:truefalsetrue:swimming yoga:false:-:truefalsefalse:yoga" ] && echo "$X1" | grep -q sport_inactive && echo "$X2" | grep -q sport_inactive && echo yes)" "$X1 | $X2"
as "$ADM" "update sports set active = true where code in ('personal_training','skiing','swimming','yoga')" >/dev/null

# A3 yoga
Y1=$(db "insert into courts (club_id, name, sport, active) values ('$K1', 'Yoga room', 'yoga', true)")
Y2=$(as "$P" "select post_match('$K1', 'yoga', $(at 4 '08:00'), $(at 4 '09:00'), null, null, 4, 'a3', null)::text")
Y2l=$(as "$P" "select set_player_level('yoga', 2)::text"); Y2s=$(as "$P" "select set_player_level('skiing', 2)::text")
Y3=$(db "insert into club_applications (applicant, kind, status, revision, country, club_name, sports) values ('$P', 'new_club', 'draft', 1, 'LB', 'Studio', array['yoga'])")
Y3b=$(db "insert into club_applications (applicant, kind, status, revision, country, club_name, sports) values ('$P', 'new_club', 'draft', 1, 'LB', 'Pool club', array['swimming','padel']) returning id")
as "$CU" "update coaches set sports = array['padel','yoga']::sport[] where profile_id = auth.uid()" >/dev/null
Y4=$(as "$CU" "select save_coach_offering(null, 'group', 'yoga', 60, 15, 8)::text")
Y4b=$(as "$CU" "select save_coach_offering(null, 'individual', 'yoga', 60, 30, 1)::text")
CL=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P', 'p') returning id")
Y5=$(as "$CU" "select create_lesson('group', 'yoga', $(at 6 '08:00'), 60, 8, null, 'Batroun beach', null, array['$CL']::uuid[], 15, null)")
Y6=$(as "$CU" "select create_lesson('group', 'yoga', $(at 6 '10:00'), 60, 8, '$K1', null, null, array['$CL']::uuid[], 15, null)")
OF=$(db "select id from coach_offerings where coach_id = '$C' and sport = 'yoga' and kind = 'individual'")
Y7=$(as "$P" "select request_lesson('$C', '$OF', $(at 8 '18:00'), null, 'beach', gen_random_uuid())::text")
ok "A3 yoga: no court, no game, no club application; offering, lesson at a place, request work; a club lesson needs approval" \
  "$(echo "$Y1" | grep -q sport_no_courts && echo "$Y2" | grep -q sport_no_games && echo "$Y2l" | grep -q sport_no_levels && ! echo "$Y2s" | grep -qiE 'error|sport_' && echo "$Y3" | grep -q club_app_sport && echo "$Y3b" | grep -qE '^[0-9a-f-]{36}' && ! echo "$Y4" | grep -qiE 'error|sport_' && echo "$Y5" | grep -qE '^[0-9a-f-]{36}' && echo "$Y6" | grep -q coach_not_approved && [ "$(db "select count(*) from lesson_requests where player_id = '$P' and sport = 'yoga'")" = 1 ] && echo yes)" "$Y1 | $Y2 | $Y2l | $Y2s | $Y3 | $Y3b | $Y4 | $Y5 | $Y6 | $Y7"

# A4 swimming
LA=$(lane "Lane 1" swimming); LB=$(lane "Lane 2" swimming)
SL=$(db "select count(distinct court_id) from club_day_slots(current_date + 3, 'swimming') where club_id = '$K1'")
db "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, created_by) values ('$K1', '$LA', $(at 3 '10:00'), $(at 3 '11:00'), 'confirmed', 'staff', 'Swim A', '$ADM')" >/dev/null
D1=$(db "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, created_by) values ('$K1', '$LA', $(at 3 '10:30'), $(at 3 '11:30'), 'confirmed', 'staff', 'Swim B', '$ADM')")
D2=$(db "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, created_by) values ('$K1', '$LB', $(at 3 '10:30'), $(at 3 '11:30'), 'confirmed', 'staff', 'Swim C', '$ADM') returning id")
S1=$(as "$P" "select post_match('$K1', 'swimming', $(at 4 '18:00'), $(at 4 '19:00'), null, null, 2, 'a4', null)::text")
as "$ADM" "update sports set has_games = true where code = 'swimming'" >/dev/null
S2=$(as "$P" "select post_match('$K1', 'swimming', $(at 4 '18:00'), $(at 4 '19:00'), null, null, 2, 'a4b', null)::text")
as "$ADM" "update sports set has_games = false where code = 'swimming'" >/dev/null
as "$CU" "update coaches set sports = array['padel','yoga','swimming']::sport[] where profile_id = auth.uid()" >/dev/null
db "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K1', 'approved')" >/dev/null
S3=$(as "$CU" "select create_lesson('individual', 'swimming', $(at 7 '09:00'), 60, 1, '$K1', null, null, array['$CL']::uuid[], 30, null)")
ok "A4 swimming: 2 lanes offered; one lane can't be double-booked, another lane can; no game until enabled, then yes; club lesson with no lane reserved" \
  "$( [ "$SL" = 2 ] && echo "$D1" | grep -qiE 'exclusion|conflict|overlap|slot' && echo "$D2" | grep -qE '^[0-9a-f-]{36}' && echo "$S1" | grep -q sport_no_games && ! echo "$S2" | grep -qiE 'error|sport_' && echo "$S3" | grep -qE '^[0-9a-f-]{36}' && [ "$(db "select booking_id is null from lessons where id = '$S3'")" = t ] && echo yes)" "lanes=$SL | $D1 | $S1 | $S2 | $S3"

# A5 switch off later
as "$ADM" "update sports set facility = null, has_lessons = false where code = 'swimming'" >/dev/null
F1=$(lane "Lane 3" swimming)
F2=$(as "$CU" "select save_coach_offering(null, 'individual', 'swimming', 60, 30, 1)::text")
ok "A5 switched off later: new lane and offering refused; existing lanes, bookings and lesson stay" \
  "$(echo "$F1" | grep -q sport_no_courts && echo "$F2" | grep -qE 'sport_no_lessons|coach_sport_unknown' && [ "$(db "select count(*) from courts where sport = 'swimming'")" = 2 ] && [ "$(db "select count(*) from bookings b join courts k on k.id = b.court_id where k.sport = 'swimming' and b.status = 'confirmed'")" = 2 ] && [ "$(db "select status from lessons where id = '$S3'")" = scheduled ] && echo yes)" "$F1 | $F2"
as "$ADM" "update sports set facility = 'lane', has_lessons = true where code = 'swimming'" >/dev/null

# A6 races
if [ -n "${PG_MODULE:-}" ]; then
  MG=$(mk manager_act); db "insert into club_staff (club_id, profile_id, role) values ('$K1', '$MG', 'owner')" >/dev/null
  LS() { sudo -u postgres env PG_MODULE="$PG_MODULE" node supabase/tests/lib/lockstep.mjs "$T" "$1" "$2" "$3" "$4"; }
  OFFQ="update sports set facility = null where code = 'swimming' returning code"; ONQ="update sports set facility = 'lane' where code = 'swimming'"
  J1=$(LS "$ADM" "$OFFQ" "$MG" "insert into courts (club_id, name, sport, active) values ('$K1', 'Race lane 1', 'swimming', true) returning id")
  R1=$(db "select count(*) from courts where name = 'Race lane 1'"); db "$ONQ" >/dev/null
  J2=$(LS "$MG" "insert into courts (club_id, name, sport, active) values ('$K1', 'Race lane 2', 'swimming', true) returning id" "$ADM" "$OFFQ")
  R2=$(db "select count(*) from courts where name = 'Race lane 2'"); db "$ONQ" >/dev/null
  ok "A6 switch-off first → the new lane waits, then is refused; lane first → the switch-off waits; never a lane created after the switch-off" \
    "$( [ "$(echo "$J1" | jq -r .waited)" = true ] && [ "$R1" = 0 ] && echo "$J1" | grep -q sport_no_courts && [ "$(echo "$J2" | jq -r .waited)" = true ] && [ "$R2" = 1 ] && echo yes)" "$J1 | $J2"
else echo "info A6 skipped (PG_MODULE not set)"; fi

# A7b facility words: only the four known ones
FW=$(as "$ADM" "update sports set facility = 'room' where code = 'yoga'")
ok "A7b a facility other than court, lane, pitch or table is refused" "$(echo "$FW" | grep -q sports_facility_known && echo yes)" "$FW"
# A7c games are posted at a club: games without a facility are refused; dropping padel's facility while games are on too
GF=$(as "$ADM" "update sports set has_games = true where code = 'yoga'")
PF=$(as "$ADM" "update sports set facility = null where code = 'padel'")
ok "A7c games need a facility: yoga with games, padel without a facility (games on) are refused" "$(echo "$GF" | grep -q sports_games_need_facility && echo "$PF" | grep -q sports_games_need_facility && echo yes)" "$GF | $PF"

# A7 admin only
E1=$(as "$P" "update sports set has_games = true where code = 'yoga' returning code")
E2=$(as "$P" "select count(*) from admin_sport_usage()")
E3=$(as "$ADM" "update sports set code = 'yoga2' where code = 'yoga'")
U=$(as "$ADM" "select coalesce((select players || '/' || coaches || '/' || courts || '/' || games || '/' || offerings || '/' || lessons || '/' || bookings from admin_sport_usage() where code = 'swimming'), 'none')")
ok "A7 a player can't change the catalogue (no row changed) or read usage; codes are permanent; admin usage counts" \
  "$( [ -z "$E1" ] && [ "$(db "select has_games from sports where code = 'yoga'")" = f ] && echo "$E2" | grep -q forbidden && echo "$E3" | grep -q sport_code_permanent && [ "$U" = "0/1/$(db "select count(*) from courts where sport = 'swimming'")/1/0/1/2" ] && echo yes)" "$E1 | $E2 | $E3 | $U"

# A8 deactivate
as "$ADM" "update sports set active = false where code = 'yoga'" >/dev/null
H1=$(db "select count(*) from lessons where sport = 'yoga'")
H2=$(as "$ADM" "delete from sports where code = 'yoga'")
ok "A8 deactivated yoga: lessons and requests stay readable; no delete while in use" "$( [ "$H1" -ge 1 ] && echo "$H2" | grep -qiE 'sport_in_use|foreign key|violates' && [ "$(db "select count(*) from lesson_requests where sport = 'yoga'")" = 1 ] && echo yes)" "$H1 | $H2"

echo "activity capabilities (draft): $pass passed, $fail failed"
[ $fail = 0 ]
