#!/usr/bin/env bash
# Stage s16 (0170, Main 26 Dec): an account that is in an upcoming lesson, coaches upcoming lessons or has an open lesson
# request can be deleted, by the immediate route (close_my_account) and by the 24-hour request (request_account_deletion,
# also the Apple Hide My Email fallback). The coaching clean-up still runs and notifies, and the closed-account lockout
# still refuses every later write by the locked account.
#   C1 a participant asks for the 24-hour deletion: recorded 'requested'; their place is removed; the coach is told
#   C2 a coach with an upcoming lesson closes now (fresh sign-in): recorded 'closing'; the lesson is cancelled; the
#      participant is told
#   C3 a player with a waiting lesson request asks for the 24-hour deletion: recorded; the request is closed
#   C4 the lockout still holds afterwards: the locked participant's own later writes are refused (account_closed),
#      in a later transaction (the clean-up mark does not leak)
#   C5 a second request by the locked account changes nothing (the same request and time)
#   C0 controls: a player with no lessons closes and requests as before
# CONTROL=no0170 (0170 left out): C1 and C2 must show the defect (refused, nothing recorded); C3 passes either way.
# Scratch copy of club090 + 0154..0169 (+ 0170). LOCAL / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/closing_cleanup.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=closing_cleanup; SRC=${SRC:-club090}; CONTROL=${CONTROL:-}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
FIX=supabase/migrations/0170_closing_cleanup_writes.sql; [ "$CONTROL" = no0170 ] && FIX=""
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql $FIX; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/ccl.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/ccl.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
claims() { echo "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@ccl.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"08:00","end":"22:00"},{"weekday":1,"start":"08:00","end":"22:00"},{"weekday":2,"start":"08:00","end":"22:00"},{"weekday":3,"start":"08:00","end":"22:00"},{"weekday":4,"start":"08:00","end":"22:00"},{"weekday":5,"start":"08:00","end":"22:00"},{"weekday":6,"start":"08:00","end":"22:00"}]'
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
newcoach() { local u c; u=$(mk "$1"); c=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$u', '{padel}', '{beginner}', 25, now(), true) returning id")
             as "$u" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null; echo "$u $c"; }
K1=$(db "select id from clubs where active and fixture_retired_at is null order by name limit 1")
read -r CU C <<<"$(newcoach coach1)"; db "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K1', 'approved')" >/dev/null
read -r CU2 C2 <<<"$(newcoach coach2)"; db "insert into coach_clubs (coach_id, club_id, status) values ('$C2', '$K1', 'approved')" >/dev/null
O2=$(db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$C2', 'individual', 'padel', 60, 25, 1, true) returning id")
P1=$(mk p1); P2=$(mk p2); P3=$(mk p3); P0=$(mk p0); P9=$(mk p9)
CL1=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P1', 'p1') returning id")
CL2=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P2', 'p2') returning id")
G1=$(as "$CU" "select create_lesson('group', 'padel', $(at 5 '10:00'), 60, 4, '$K1', null, null, array['$CL1', '$CL2']::uuid[], 20, null)")
echo "$G1" | grep -qE '^[0-9a-f-]{36}$' || { echo "fixture lesson: $G1"; exit 2; }
RQ=$(as "$P3" "select request_lesson('$C2', '$O2', $(at 6 '11:00'), '$K1', null, gen_random_uuid())")
echo "$RQ" | grep -qE '[0-9a-f-]{36}' || { echo "fixture request: $RQ"; exit 2; }
st() { db "select coalesce(string_agg(status, ','), 'none') from account_deletions where subject_id = '$1'"; }
expect() {  # name, condition-ok (yes/no) under the fix; under CONTROL=no0170 the C1-C3 cases must show the defect instead
  if [ "$CONTROL" = no0170 ]; then ok "$1: CONTROL no0170 -> the defect shows (refused, nothing recorded)" "$( [ "$2" != yes ] && echo yes)" "$3"
  else ok "$1" "$2" "$3"; fi; }

# C1
N0=$(db "select count(*) from notifications where profile_id = '$CU' and lesson_id = '$G1'")
R1=$(as "$P1" "select request_account_deletion('web')")
S1=$(st "$P1"); PS1=$(db "select status from lesson_participants where lesson_id = '$G1' and client_id = '$CL1'")
N1=$(db "select count(*) from notifications where profile_id = '$CU' and lesson_id = '$G1'")
expect "C1 a participant's 24-hour request is recorded; their place is removed; the coach is told" \
  "$( [ "$S1" = requested ] && [ "$PS1" = removed ] && [ "$N1" -gt "$N0" ] && echo yes)" "$R1 | $S1 | place $PS1 | coach notices $N0->$N1"
# C2
NP0=$(db "select count(*) from notifications where profile_id = '$P2' and lesson_id = '$G1'")
R2=$(as "$CU" "select close_my_account('web')")
S2=$(st "$CU"); LS2=$(db "select status from lessons where id = '$G1'")
NP1=$(db "select count(*) from notifications where profile_id = '$P2' and lesson_id = '$G1'")
expect "C2 a coach closes now: recorded 'closing'; the lesson is cancelled; the participant is told" \
  "$( [ "$S2" = closing ] && [ "$LS2" = cancelled ] && [ "$NP1" -gt "$NP0" ] && echo yes)" "$R2 | $S2 | lesson $LS2 | notices $NP0->$NP1"
# C3
R3=$(as "$P3" "select request_account_deletion('web')")
S3=$(st "$P3"); RQS=$(db "select status from lesson_requests where id = (select id from lesson_requests where player_id = '$P3' order by created_at desc limit 1)" 2>&1)
ok "C3 a player with a waiting lesson request: 24-hour request recorded; the request no longer waits (not affected by the defect)" \
  "$( [ "$S3" = requested ] && [ "$RQS" != pending ] && echo yes)" "$R3 | $S3 | request $RQS"
if [ -z "$CONTROL" ]; then
  # C4: a later write by the locked participant, through the API, is refused
  W4=$(as "$P1" "select set_club_favourite('$K1', true)::text")
  ok "C4 afterwards the locked account's own writes are refused (the clean-up mark does not leak)" "$(echo "$W4" | grep -q account_closed && echo yes)" "$W4"
  # C5: a second request by the same locked account is refused and changes nothing
  A5=$(db "select requested_at from account_deletions where subject_id = '$P1'")
  W5=$(as "$P1" "select request_account_deletion('web')"); S5=$(st "$P1"); B5=$(db "select requested_at from account_deletions where subject_id = '$P1'")
  ok "C5 a second request by the locked account changes nothing (same request, same time)" "$( [ "$S5" = requested ] && [ "$A5" = "$B5" ] && echo yes)" "$W5 | $S5 | $A5 -> $B5"
fi
# C0 controls
R0=$(as "$P0" "select close_my_account('web')"); R9=$(as "$P9" "select request_account_deletion('web')")
ok "C0 controls: a player with no lessons closes now and another asks for 24 hours, as before" "$( [ "$(st "$P0")" = closing ] && [ "$(st "$P9")" = requested ] && echo yes)" "$R0 | $R9"
echo "closing clean-up (0170)${CONTROL:+ CONTROL=$CONTROL}: $pass passed, $fail failed"
[ $fail = 0 ]
