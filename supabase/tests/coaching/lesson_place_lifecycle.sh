#!/usr/bin/env bash
# M7 (26 Dec): the lesson-place lifecycle beyond a hidden club (draft 0173 applied, as lesson_place101.sh). Local only.
#   L1 the coach's approval at the club REMOVED after a player's request was sent: can the coach still accept it there?
#   L2 a coach's own lesson (create_lesson) at a club where the coach was never approved
#   L3 a lesson moved (update_lesson) to a club where the coach is not approved
#   L4 an existing lesson at a club hidden later: the coach can cancel it; the row is kept (history), status cancelled
#   L5 an existing lesson at a club hidden later: a participant can leave it
#   L6 control: the same calls at a club where the coach IS approved and which is open succeed
#   L7 (with 0175) a lesson at a club where the coach is not approved but linked to the coach's own booking there
# DRAFT0175=1 applies draft 0175: then L1-L3 must be refused (place_unavailable) and L7 must succeed.
# Lessons have no court (lessons.place_club_id only; a court is reached only through an optional booking, whose own
# rules apply), so "court disabled" has no lesson path. Findings are printed as FINDING lines; the suite fails only on
# an L4–L6 regression.
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/lesson_place_lifecycle.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lplife; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
EXTRA=""; [ -n "${DRAFT0175:-}" ] && EXTRA=supabase/drafts/101-coaching-place/0175_lesson_place_coach_approved.sql
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/drafts/101-coaching-place/0173_lesson_place_active.sql $EXTRA; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lplife.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lplife.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
# without 0175: a FINDING line (the defect is shown); with DRAFT0175=1: the same case must be refused (place_unavailable)
finding() { if [ -n "${DRAFT0175:-}" ]; then echo "FAIL $1 with 0175 — $2"; fail=$((fail+1)); else echo "FINDING $1 — $2"; fi; }
refused() { if [ -n "${DRAFT0175:-}" ]; then ok "$1 with 0175: refused" "$(echo "$2" | grep -q place_unavailable && echo yes)" "$2"; else echo "info $1 refused: $2"; fi; }
isid() { echo "$1" | grep -qE '^[0-9a-f-]{36}$'; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@lpl.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"08:00","end":"22:00"},{"weekday":1,"start":"08:00","end":"22:00"},{"weekday":2,"start":"08:00","end":"22:00"},{"weekday":3,"start":"08:00","end":"22:00"},{"weekday":4,"start":"08:00","end":"22:00"},{"weekday":5,"start":"08:00","end":"22:00"},{"weekday":6,"start":"08:00","end":"22:00"}]'
CU=$(mk coach); C=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$CU', '{padel}', '{beginner}', 25, now(), true) returning id")
as "$CU" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null
O=$(db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$C', 'individual', 'padel', 60, 25, 1, true) returning id")
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
req() { as "$1" "select request_lesson('$C', '$O', $2, '$3', null, gen_random_uuid())"; }
acc() { as "$CU" "select decide_lesson_request('$1', true, null, $(db "select rev from lesson_requests where id = '$1'"))"; }
mkl() { as "$CU" "select create_lesson('$1', 'padel', $2, 60, $3, '$4', null, null, '{}'::uuid[], 20, null)"; }
CLUBS=$(db "select string_agg(id::text, ' ' order by name) from (select id, name from clubs where active and fixture_retired_at is null order by name limit 3) x")
read -r K1 K2 K3 <<<"$CLUBS"
db "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K1', 'approved'), ('$C', '$K2', 'approved')" >/dev/null   # never at K3
P1=$(mk p1); P2=$(mk p2)

# L6 control first
R6=$(req "$P1" "$(at 3 '09:00')" "$K1"); L6=$(acc "$R6"); M6=$(mkl individual "$(at 3 '11:00')" 1 "$K1")
ok "L6 control: request + accept and create_lesson at an approved, open club succeed" "$(isid "$R6" && isid "$L6" && isid "$M6" && echo yes)" "$R6 | $L6 | $M6"

# L1 approval removed after the request
R1=$(req "$P1" "$(at 4 '09:00')" "$K2"); db "update coach_clubs set status = 'removed' where coach_id = '$C' and club_id = '$K2'" >/dev/null
A1=$(acc "$R1")
if isid "$A1"; then finding L1 "the coach's approval at the club was removed after the request; the accept still created lesson $A1 there"; else refused L1 "$A1"; fi
db "update coach_clubs set status = 'approved' where coach_id = '$C' and club_id = '$K2'" >/dev/null

# L2 never approved
A2=$(mkl individual "$(at 5 '09:00')" 1 "$K3")
if isid "$A2"; then finding L2 "create_lesson put a lesson at a club where the coach was never approved ($A2)"; else refused L2 "$A2"; fi

# L3 moved to an unapproved club
M3=$(mkl individual "$(at 6 '09:00')" 1 "$K1")
U3=$(as "$CU" "select update_lesson('$M3', (select rev from lessons where id = '$M3'), $(at 6 '09:00'), 60, 1, '$K3', null, null, null)")
P3=$(db "select place_club_id = '$K3' from lessons where id = '$M3'")
if [ "$P3" = t ]; then finding L3 "update_lesson moved a lesson to a club where the coach is not approved"; else refused L3 "$U3"; fi

# L4/L5 hidden later: cancel and leave still work, rows kept
CL2=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P2', 'p2') returning id")
G4=$(as "$CU" "select create_lesson('group', 'padel', $(at 7 '09:00'), 60, 4, '$K1', null, null, array['$CL2']::uuid[], 20, null)")
IN=$(db "select count(*) from lesson_participants where lesson_id = '$G4' and client_id = '$CL2' and status = 'in'")
db "update clubs set active = false where id = '$K1'" >/dev/null
LV=$(as "$P2" "select leave_lesson('$G4')")
LS=$(db "select status from lesson_participants where lesson_id = '$G4' and client_id = '$CL2'")
ok "L5 a participant can leave a lesson at a club hidden later (in → left, row kept)" "$( [ "$IN" = 1 ] && [ "$LS" = left ] && echo yes)" "$G4 | in=$IN | $LV | $LS"
CX=$(as "$CU" "select cancel_lesson('$M6', (select rev from lessons where id = '$M6'), 'club closed')")
CS=$(db "select status || '|' || (cancelled_at is not null) || '|' || (place_club_id = '$K1') from lessons where id = '$M6'")
ok "L4 the coach can cancel a lesson at a club hidden later; the row is kept with its place (history)" "$( [ "$CS" = "cancelled|true|true" ] && echo yes)" "$CX | $CS"
if [ -n "${DRAFT0175:-}" ]; then
  CT=$(db "select id from courts where club_id = '$K3' and active order by name limit 1")
  BK=$(db "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$K3', '$CT', '$CU', $(at 9 '09:00'), $(at 9 '10:00'), 'confirmed', 'staff') returning id" 2>&1)
  A7=$(as "$CU" "select create_lesson('individual', 'padel', $(at 9 '09:00'), 60, 1, '$K3', null, '$BK', '{}'::uuid[], 20, null)")
  ok "L7 with 0175: a lesson at an unapproved club on the coach's own booking there is created" "$(isid "$A7" && echo yes)" "$BK | $A7"
fi
echo "lesson place lifecycle: $pass passed, $fail failed; findings above (FINDING lines) are for review, not failures"
[ $fail = 0 ]
