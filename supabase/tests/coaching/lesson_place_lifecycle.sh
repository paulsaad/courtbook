#!/usr/bin/env bash
# M7 / D-M7 (26 Dec): a lesson's club place needs the coach's APPROVAL at that club (draft 0175, after 0173). Local only.
#   L6  control: request + accept, create_lesson at a club where the coach is approved and which is open succeed
#   L1  the approval REMOVED after a player's request was sent: the coach's accept must be refused
#   L2  create_lesson at a club where the coach was never approved: refused
#   L3  update_lesson moving a lesson to such a club: refused
#   L7  the coach's own court booking at that club does NOT bypass it (Paul, D-M7): refused
#   L4  a lesson at a club hidden later: the coach can still cancel it; the row is kept with its place
#   L5  the same: a participant can still leave it (in -> left, row kept)
#   L9  approval removed AFTER a lesson was created: the lesson is kept; a participant can leave; the coach can change
#       its time (the place is not set again) and can cancel it; history kept
#   L8  races, proven by lib/lockstep.mjs, for create_lesson, the accept of a request and update_lesson moving a lesson,
#       each in both orders: removal first -> the lesson call waits, then is refused; lesson first -> the removal waits,
#       then succeeds, the lesson is kept. CONTROL=nolock (with DRAFT0175=1): 0175 without FOR SHARE -> a lesson-first
#       removal no longer waits, so the lock is what orders them
# Without DRAFT0175=1, the cases 0175 closes (L1, L2, L3, L7, removal-first races) print FINDING lines (today's
# behaviour) and only the preservation cases (L4, L5, L6, L9, lesson-first races) are judged. With DRAFT0175=1, every
# case is judged.
#   PSQL="sudo -u postgres psql" [DRAFT0175=1 [CONTROL=nolock]] bash supabase/tests/coaching/lesson_place_lifecycle.sh
# Lessons have no court (place_club_id only); a court is reached only through an optional booking with its own rules.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lplife; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
EXTRA=""; [ -n "${DRAFT0175:-}" ] && EXTRA=supabase/drafts/101-coaching-place/0175_lesson_place_coach_approved.sql
if [ "${CONTROL:-}" = nolock ]; then   # the same draft without its FOR SHARE (control only)
  sed 's/ for share)/)/' "$EXTRA" > /tmp/lplife_nolock.sql; grep -q 'for share' /tmp/lplife_nolock.sql && { echo "control edit failed"; exit 2; }; EXTRA=/tmp/lplife_nolock.sql
fi
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/drafts/101-coaching-place/0173_lesson_place_active.sql $EXTRA; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lplife.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lplife.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
# a case 0175 closes: refused with 0175; without it, a FINDING line shows today's behaviour
closes() { local name=$1 refusedok=$2 got=$3
  if [ -n "${DRAFT0175:-}" ]; then ok "$name (0175: refused)" "$refusedok" "$got"
  else [ "$refusedok" = yes ] && echo "info $name already refused: $got" || echo "FINDING $name — $got"; fi; }
isid() { echo "$1" | grep -qE '^[0-9a-f-]{36}$'; }
unav() { echo "$1" | grep -q place_unavailable && echo yes; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@lpl.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"08:00","end":"22:00"},{"weekday":1,"start":"08:00","end":"22:00"},{"weekday":2,"start":"08:00","end":"22:00"},{"weekday":3,"start":"08:00","end":"22:00"},{"weekday":4,"start":"08:00","end":"22:00"},{"weekday":5,"start":"08:00","end":"22:00"},{"weekday":6,"start":"08:00","end":"22:00"}]'
CU=$(mk coach); C=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$CU', '{padel}', '{beginner}', 25, now(), true) returning id")
as "$CU" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null
O=$(db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$C', 'individual', 'padel', 60, 25, 1, true) returning id")
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
req() { as "$1" "select request_lesson('$C', '$O', $2, '$3', null, gen_random_uuid())"; }
accsql() { echo "select decide_lesson_request('$1', true, null, $(db "select rev from lesson_requests where id = '$1'"))::text"; }
acc() { as "$CU" "$(accsql "$1")"; }
mkl() { as "$CU" "select create_lesson('$1', 'padel', $2, 60, $3, '$4', null, null, '{}'::uuid[], 20, null)"; }
CLUBS=$(db "select string_agg(id::text, ' ' order by name) from (select id, name from clubs where active and fixture_retired_at is null order by name limit 3) x")
read -r K1 K2 K3 <<<"$CLUBS"
[ -n "$K3" ] || { echo "needs 3 open clubs in $SRC"; exit 2; }
db "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K1', 'approved'), ('$C', '$K2', 'approved')" >/dev/null   # never at K3
OWN=$(mk owner); db "insert into club_staff (club_id, profile_id, role) values ('$K2', '$OWN', 'owner')" >/dev/null
remove() { as "$OWN" "select decide_coach_club('$C', '$1', false)"; }
reapprove() { db "update coach_clubs set status = 'approved' where coach_id = '$C' and club_id = '$1'" >/dev/null; }
P1=$(mk p1); P2=$(mk p2); P3=$(mk p3)

R6=$(req "$P1" "$(at 3 '09:00')" "$K1"); L6=$(acc "$R6"); M6=$(mkl individual "$(at 3 '11:00')" 1 "$K1")
ok "L6 control: request + accept and create_lesson at an approved, open club succeed" "$(isid "$R6" && isid "$L6" && isid "$M6" && echo yes)" "$R6 | $L6 | $M6"

R1=$(req "$P1" "$(at 4 '09:00')" "$K2"); remove "$K2" >/dev/null
A1=$(acc "$R1"); closes "L1 accept after the approval was removed" "$(unav "$A1")" "$A1"
reapprove "$K2"
A2=$(mkl individual "$(at 5 '09:00')" 1 "$K3"); closes "L2 create_lesson where the coach was never approved" "$(unav "$A2")" "$A2"
M3=$(mkl individual "$(at 6 '09:00')" 1 "$K1")
U3=$(as "$CU" "select update_lesson('$M3', (select rev from lessons where id = '$M3'), $(at 6 '09:00'), 60, 1, '$K3', null, null, null)")
P3K=$(db "select place_club_id = '$K3' from lessons where id = '$M3'")
closes "L3 update_lesson moving a lesson to an unapproved club" "$( [ "$P3K" = f ] && unav "$U3")" "$U3 | moved=$P3K"
CT=$(db "select id from courts where club_id = '$K3' order by name limit 1")
BK=$(db "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$K3', '$CT', '$CU', $(at 9 '09:00'), $(at 9 '10:00'), 'confirmed', 'staff') returning id" 2>&1)
A7=$(as "$CU" "select create_lesson('individual', 'padel', $(at 9 '09:00'), 60, 1, '$K3', null, '$BK', '{}'::uuid[], 20, null)")
isid "$BK" || echo "info L7 booking fixture: $BK"
closes "L7 the coach's own court booking there does not bypass the approval" "$(unav "$A7")" "booking ${BK:0:8} | $A7"

# L4/L5: hidden later (0173's preservation)
CL2=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P2', 'p2') returning id")
G4=$(as "$CU" "select create_lesson('group', 'padel', $(at 7 '09:00'), 60, 4, '$K1', null, null, array['$CL2']::uuid[], 20, null)")
IN=$(db "select count(*) from lesson_participants where lesson_id = '$G4' and client_id = '$CL2' and status = 'in'")
db "update clubs set active = false where id = '$K1'" >/dev/null
LV=$(as "$P2" "select leave_lesson('$G4')"); LS5=$(db "select status from lesson_participants where lesson_id = '$G4' and client_id = '$CL2'")
ok "L5 a participant can leave a lesson at a club hidden later (in -> left, row kept)" "$( [ "$IN" = 1 ] && [ "$LS5" = left ] && echo yes)" "$G4 | in=$IN | $LV | $LS5"
CX=$(as "$CU" "select cancel_lesson('$M6', (select rev from lessons where id = '$M6'), 'club closed')")
CS=$(db "select status || '|' || (cancelled_at is not null) || '|' || (place_club_id = '$K1') from lessons where id = '$M6'")
ok "L4 the coach can cancel a lesson at a club hidden later; the row is kept with its place" "$( [ "$CS" = "cancelled|true|true" ] && echo yes)" "$CX | $CS"

# L9: approval removed after the lesson exists
reapprove "$K2"
CL3=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P3', 'p3') returning id")
G9=$(as "$CU" "select create_lesson('group', 'padel', $(at 8 '09:00'), 60, 4, '$K2', null, null, array['$CL3']::uuid[], 20, null)")
RM9=$(remove "$K2"); ST9=$(db "select status from coach_clubs where coach_id = '$C' and club_id = '$K2'")
KEPT=$(db "select status || '|' || (place_club_id = '$K2') from lessons where id = '$G9'")
LV9=$(as "$P3" "select leave_lesson('$G9')"); LS9=$(db "select status from lesson_participants where lesson_id = '$G9' and client_id = '$CL3'")
U9=$(as "$CU" "select update_lesson('$G9', (select rev from lessons where id = '$G9'), $(at 8 '10:00'), 60, 4, '$K2', null, null, null)")
T9=$(db "select lower(during) = $(at 8 '10:00') from lessons where id = '$G9'")
C9=$(as "$CU" "select cancel_lesson('$G9', (select rev from lessons where id = '$G9'), 'coach no longer at the club')")
S9=$(db "select status || '|' || (place_club_id = '$K2') from lessons where id = '$G9'")
ok "L9 approval removed after creation: lesson kept, participant leaves, time change allowed (place unchanged), cancel works, history kept" \
  "$( isid "$G9" && [ "$ST9" = removed ] && [ "$KEPT" = "scheduled|true" ] && [ "$LS9" = left ] && [ "$T9" = t ] && [ "$S9" = "cancelled|true" ] && echo yes)" \
  "$G9 | $ST9 | $KEPT | leave $LS9 | time $T9 ($U9) | $S9 ($C9)"

# L8: approval removal racing each way a lesson's place is set, both orders, proven by lib/lockstep.mjs (session B is
# seen waiting on a lock before session A commits). Removal first: B (the lesson call) waits, then is refused. Lesson
# first: B (the removal) waits, then succeeds, and the lesson made first is kept. CONTROL=nolock applies 0175 WITHOUT
# its FOR SHARE: then a lesson-first removal does not wait (the lock is what orders them).
P4=$(mk p4); P5=$(mk p5)
RMSQL="select decide_coach_club('$C', '$K2', false)::text"
race() {  # name, order (removal|lesson), lesson sql, how to check the lesson afterwards (sql returning t when kept)
  local name=$1 order=$2 lsql=$3 kept=$4 J W A B
  reapprove "$K2"
  if [ "$order" = removal ]; then J=$(LS "$OWN" "$RMSQL" "$CU" "$lsql"); else J=$(LS "$CU" "$lsql" "$OWN" "$RMSQL"); fi
  W=$(echo "$J" | jq -r .waited); A=$(echo "$J" | jq -r '.a.ok'); B=$(echo "$J" | jq -r '.b.error // .b.value')
  local ST; ST=$(db "select status from coach_clubs where coach_id = '$C' and club_id = '$K2'")
  if [ -z "${DRAFT0175:-}" ]; then
    if [ "$order" = removal ]; then echo "FINDING $name (no 0175: the lesson call does not wait and is not refused) — waited=$W lesson=$B"
    else local K; K=$(db "$kept"); ok "$name (no 0175): the removal succeeds and the lesson made first is kept" "$( [ "$ST" = removed ] && [ "$K" = t ] && echo yes)" "$J | $ST | kept=$K"; fi
  elif [ "${CONTROL:-}" = nolock ]; then
    if [ "$order" = lesson ]; then ok "$name CONTROL nolock: without FOR SHARE the removal does NOT wait" "$( [ "$W" = false ] && echo yes)" "$J"
    else echo "info $name (nolock): waited=$W lesson=$B"; fi
  elif [ "$order" = removal ]; then
    ok "$name: removal first -> the lesson call waits, then is refused" "$( [ "$W" = true ] && [ "$A" = true ] && unav "$B")" "$J"
  else
    local K; K=$(db "$kept")
    ok "$name: lesson first -> the removal waits, then succeeds; the lesson is kept" "$( [ "$W" = true ] && [ "$A" = true ] && [ "$(echo "$J" | jq -r .b.ok)" = true ] && [ "$ST" = removed ] && [ "$K" = t ] && echo yes)" "$J | $ST | kept=$K"
  fi
}
cl() { echo "select create_lesson('individual', 'padel', $(at "$1" '09:00'), 60, 1, '$K2', null, null, '{}'::uuid[], 20, null)::text"; }
race "L8-create" removal "$(cl 10)" "select true"
race "L8-create" lesson "$(cl 11)" "select exists (select 1 from lessons where coach_id = '$C' and place_club_id = '$K2' and lower(during) = $(at 11 '09:00') and status = 'scheduled')"
reapprove "$K2"; RQa=$(req "$P2" "$(at 12 '09:00')" "$K2"); isid "$RQa" || echo "info request fixture: $RQa"
race "L8-accept" removal "$(accsql "$RQa")" "select true"
reapprove "$K2"; RQb=$(req "$P4" "$(at 13 '09:00')" "$K2"); isid "$RQb" || echo "info request fixture: $RQb"
race "L8-accept" lesson "$(accsql "$RQb")" "select exists (select 1 from lessons l join lesson_requests q on q.lesson_id = l.id where q.id = '$RQb' and l.place_club_id = '$K2')"
db "update clubs set active = true where id = '$K1'" >/dev/null   # K1 open again (it was hidden for L4/L5)
MV1=$(mkl individual "$(at 14 '09:00')" 1 "$K1"); MV2=$(mkl individual "$(at 15 '09:00')" 1 "$K1")
mv() { echo "select update_lesson('$1', (select rev from lessons where id = '$1'), $(at "$2" '09:00'), 60, 1, '$K2', null, null, null)::text"; }
race "L8-move" removal "$(mv "$MV1" 14)" "select true"
[ -n "${DRAFT0175:-}" ] && [ -z "${CONTROL:-}" ] && ok "L8-move removal first: the lesson stayed where it was" "$( [ "$(db "select place_club_id = '$K1' from lessons where id = '$MV1'")" = t ] && echo yes)" "$(db "select place_club_id from lessons where id = '$MV1'")"
race "L8-move" lesson "$(mv "$MV2" 15)" "select place_club_id = '$K2' and status = 'scheduled' from lessons where id = '$MV2'"
echo "lesson place lifecycle${DRAFT0175:+ with 0175}: $pass passed, $fail failed"
[ $fail = 0 ]
