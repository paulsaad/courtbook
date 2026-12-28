#!/usr/bin/env bash
# D-M7 (Paul's final rules, 26 Dec brief): a lesson's club place and its time need the coach's CURRENT approval at
# that club (0173 = draft 0175 v4) and an open club (0172 = draft 0173), stage s17 with its hardening 0174. Local only; both drafts applied. Cases by the brief's list:
#   T0  control: approved + open club -> create, accept, move to another approved club, own booking at an approved club
#   T1  approval removed before creation (create; accept of a request sent earlier); never approved; refused
#   T2  approval removed WHILE accepting a request: both orders (lockstep)
#   T3  approval removed WHILE moving a lesson: both orders; moving to an unapproved destination refused
#   T4  rescheduling an existing lesson at the club after losing approval: refused, time unchanged
#   T5  extending (or shortening) its duration after losing approval: refused
#   T6  approval removal and rescheduling concurrently: both orders
#   T7  the coach's ordinary court booking at an unapproved club does not admit a lesson there
#   T8  after removal: cancellation, participant withdrawal, attendance and payment records still work
#   T9  existing lessons stay visible and valid; correcting unrelated information (note, capacity) neither cancels
#       nor rewrites them
#   T10 approval restored through the normal path (coach re-applies, club approves) -> a new lesson is allowed; a coach
#       cannot write an 'approved' row directly (the table path)
#   T11 club hidden after a lesson is created: kept, visible, cancellable; rescheduling there refused
#   T12 0173 + 0175 together: closed club reported first; open + unapproved -> coach_not_approved
#   T13 (v4) after removal: adding a new participant, or putting a removed one back, is refused; existing
#       participants remain; removing a participant still works
#   R   approval removal vs create_lesson, both orders; R-add: removal vs add_lesson_participant, both orders
# Codes: 0175 'coach_not_approved', 0173 'place_unavailable'.
# Negative controls (each must FAIL to protect, and the suite checks that it does):
#   CONTROL=no0175  -> without 0175 the approval cases are NOT refused (T1, T4, T5, T7, removal-first races)
#   CONTROL=nolock  -> 0175 without FOR SHARE: lesson-first removals no longer wait (the lock orders them)
#   PSQL="sudo -u postgres psql" [CONTROL=no0175|nolock] bash supabase/tests/coaching/lesson_place_lifecycle.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lplife; SRC=${SRC:-club090}; CONTROL=${CONTROL:-}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
D175=supabase/migrations/0173_lesson_place_coach_approved.sql; H172=supabase/migrations/0174_s17_internal_helper_grants.sql
case "$CONTROL" in
  no0175) D175=""; H172="" ;;
  nolock) sed 's/ for share)/)/' "$D175" > /tmp/lplife_nolock.sql; grep -q 'for share' /tmp/lplife_nolock.sql && { echo "control edit failed"; exit 2; }; D175=/tmp/lplife_nolock.sql; H172="" ;;
  "") ;; *) echo "unknown CONTROL"; exit 2 ;;
esac
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[01]_*.sql supabase/migrations/0172_lesson_place_active.sql $D175 $H172; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lplife.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lplife.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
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
P1=$(mk p1); P2=$(mk p2); P3=$(mk p3); P4=$(mk p4); P5=$(mk p5); P6=$(mk p6)
nap() { echo "$1" | grep -q coach_not_approved && echo yes; }
unav() { echo "$1" | grep -q place_unavailable && echo yes; }
# judged by mode: an approval case is refused with 0175; with CONTROL=no0175 it must go through (the control proves
# the test would see a missing protection); with nolock it is not judged (the races are)
approval() { local name=$1 refused=$2 got=$3
  case "$CONTROL" in
    "") ok "$name: refused (coach_not_approved)" "$refused" "$got" ;;
    no0175) ok "$name: CONTROL no0175 -> NOT refused" "$( [ "$refused" != yes ] && echo yes)" "$got" ;;
    nolock) [ "$refused" = yes ] && echo "info $name (nolock): refused" || echo "info $name (nolock): $got" ;;
  esac; }
judge() { [ "$CONTROL" = "" ] || [ "$CONTROL" = no0175 ] && ok "$@" || echo "info (nolock) $1"; }
upd() {  # lesson day time minutes capacity club note
  local club=null; [ -n "${6:-}" ] && club="'$6'"
  local note=null; [ -n "${7:-}" ] && note="'$7'"
  echo "select update_lesson('$1', (select rev from lessons where id = '$1'), $(at "$2" "$3"), $4, $5, $club, null, null, $note)::text"; }
during() { db "select to_char(lower(during) at time zone 'Asia/Beirut', 'DD HH24:MI') || '+' || extract(epoch from upper(during) - lower(during))::int / 60 from lessons where id = '$1'"; }

# ---- T0 control
R0=$(req "$P1" "$(at 3 '09:00')" "$K1"); A0=$(acc "$R0"); M0=$(mkl individual "$(at 3 '11:00')" 1 "$K1")
U0=$(as "$CU" "$(upd "$M0" 3 '11:00' 60 1 "$K2")"); MOV0=$(db "select place_club_id = '$K2' from lessons where id = '$M0'")
CT1=$(db "select id from courts where club_id = '$K1' order by name limit 1")
BK1=$(db "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$K1', '$CT1', '$CU', $(at 16 '09:00'), $(at 16 '10:00'), 'confirmed', 'staff') returning id")
OB0=$(as "$CU" "select create_lesson('individual', 'padel', $(at 16 '09:00'), 60, 1, '$K1', null, '$BK1', '{}'::uuid[], 20, null)")
ok "T0 control: request+accept, create, move to another approved club, own booking at an approved club" "$(isid "$R0" && isid "$A0" && isid "$M0" && [ "$MOV0" = t ] && isid "$OB0" && echo yes)" "$R0 | $A0 | $M0 | moved=$MOV0 ($U0) | $OB0"

# ---- T1 removal before creation
R1=$(req "$P1" "$(at 4 '09:00')" "$K2"); remove "$K2" >/dev/null
A1=$(acc "$R1"); approval "T1a accept of a request sent before the removal" "$(nap "$A1")" "$A1"
C1=$(mkl individual "$(at 4 '11:00')" 1 "$K2"); approval "T1b create_lesson after the removal" "$(nap "$C1")" "$C1"
C1c=$(mkl individual "$(at 4 '13:00')" 1 "$K3"); approval "T1c create_lesson where never approved" "$(nap "$C1c")" "$C1c"
reapprove "$K2"

# ---- T7 own court booking at an unapproved club
CT3=$(db "select id from courts where club_id = '$K3' order by name limit 1")
BK3=$(db "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$K3', '$CT3', '$CU', $(at 9 '09:00'), $(at 9 '10:00'), 'confirmed', 'staff') returning id")
A7=$(as "$CU" "select create_lesson('individual', 'padel', $(at 9 '09:00'), 60, 1, '$K3', null, '$BK3', '{}'::uuid[], 20, null)")
approval "T7 the coach's own court booking at an unapproved club" "$(nap "$A7")" "booking ${BK3:0:8} | $A7"

# ---- T3 (non-race part) move to an unapproved destination
M3=$(mkl individual "$(at 6 '09:00')" 1 "$K1")
U3=$(as "$CU" "$(upd "$M3" 6 '09:00' 60 1 "$K3")"); P3K=$(db "select place_club_id = '$K1' from lessons where id = '$M3'")
approval "T3a move to a club where the coach is not approved (stays put)" "$( [ "$P3K" = t ] && nap "$U3")" "$U3 | stayed=$P3K"

# ---- T4/T5/T8/T9: lessons made while approved, then the approval is removed (K2)
CL2=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P2', 'p2') returning id")
CL3=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P3', 'p3') returning id")
G=$(as "$CU" "select create_lesson('group', 'padel', $(at 8 '09:00'), 60, 4, '$K2', null, null, array['$CL2', '$CL3']::uuid[], 20, null)")
G2=$(as "$CU" "select create_lesson('group', 'padel', $(at 8 '15:00'), 60, 4, '$K2', null, null, array['$CL3']::uuid[], 20, null)")
GP=$(as "$CU" "select create_lesson('group', 'padel', $(at 2 '09:00'), 60, 4, '$K2', null, null, array['$CL2']::uuid[], 20, null)")
isid "$G" && isid "$G2" && isid "$GP" || echo "info fixtures: $G | $G2 | $GP"
remove "$K2" >/dev/null
B4=$(during "$G"); U4=$(as "$CU" "$(upd "$G" 8 '10:00' 60 4 "$K2")"); A4=$(during "$G")
approval "T4 reschedule at the club after losing approval (time unchanged)" "$( [ "$A4" = "$B4" ] && nap "$U4")" "$U4 | $B4 -> $A4"
U5=$(as "$CU" "$(upd "$G" 8 '09:00' 90 4 "$K2")"); A5=$(during "$G")
approval "T5a extend the duration after losing approval" "$( [ "$A5" = "$B4" ] && nap "$U5")" "$U5 | $B4 -> $A5"
U5b=$(as "$CU" "$(upd "$G" 8 '09:00' 45 4 "$K2")"); A5b=$(during "$G")
approval "T5b shorten the duration after losing approval (any change of time is a reschedule)" "$( [ "$A5b" = "$B4" ] && nap "$U5b")" "$U5b | $B4 -> $A5b"
# T13 (v4): participants after removal (G: P2 and P3 in it)
P7=$(mk p7); CL7=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P7', 'p7') returning id")
AD=$(as "$CU" "select add_lesson_participant('$G', '$CL7', 20)::text"); N7=$(db "select count(*) from lesson_participants where lesson_id = '$G' and client_id = '$CL7'")
approval "T13a add a new participant after losing approval (no row written)" "$( [ "$N7" = 0 ] && nap "$AD")" "$AD | rows=$N7"
RMP=$(as "$CU" "select remove_lesson_participant('$G', '$CL3')"); RS3=$(db "select status from lesson_participants where lesson_id = '$G' and client_id = '$CL3'")
BK=$(as "$CU" "select add_lesson_participant('$G', '$CL3', 20)::text"); RS3b=$(db "select status from lesson_participants where lesson_id = '$G' and client_id = '$CL3'")
approval "T13b put a removed participant back after losing approval (stays removed)" "$( [ "$RS3b" = removed ] && nap "$BK")" "$BK | $RS3b"
IN2=$(db "select status from lesson_participants where lesson_id = '$G' and client_id = '$CL2'")
judge "T13c after removal: the existing participant remains in; removing a participant still works" "$( [ "$IN2" = in ] && [ "$RS3" = removed ] && echo yes)" "p2=$IN2 | remove: $RMP $RS3"
# T9: unrelated correction (note, capacity), same time and place
RV=$(db "select rev from lessons where id = '$G'"); U9=$(as "$CU" "$(upd "$G" 8 '09:00' 60 6 "$K2" 'bring balls')")
S9=$(db "select status || '|' || capacity || '|' || coalesce(note, '') || '|' || (rev > $RV) || '|' || (place_club_id = '$K2') from lessons where id = '$G'")
V9=$(as "$P2" "select count(*) from lessons where id = '$G' and status = 'scheduled'")
judge "T9 after removal: the lesson stays scheduled and visible to its player; a note/capacity correction is saved without cancelling or moving it" \
  "$( [ "$S9" = "scheduled|6|bring balls|true|true" ] && [ "$V9" = 1 ] && [ "$(during "$G")" = "$B4" ] && echo yes)" "$U9 | $S9 | visible=$V9"
# T8: withdrawal, cancellation, attendance and payment after removal
LV=$(as "$P3" "select leave_lesson('$G2')"); LS8=$(db "select status from lesson_participants where lesson_id = '$G2' and client_id = '$CL3'")
CX=$(as "$CU" "select cancel_lesson('$G2', (select rev from lessons where id = '$G2'), 'not at this club any more')")
CS=$(db "select status || '|' || (cancelled_at is not null) || '|' || (place_club_id = '$K2') from lessons where id = '$G2'")
db "set session_replication_role = replica; update lessons set during = tstzrange(now() - interval '3 hours', now() - interval '2 hours', '[)') where id = '$GP'" >/dev/null
LP=$(db "select id from lesson_participants where lesson_id = '$GP' and client_id = '$CL2'")
AT=$(as "$CU" "select set_lesson_attendance('$LP', true)"); PY=$(as "$CU" "select set_lesson_payment('$LP', 20, 'cash')")
AP=$(db "select attended || '|' || paid_usd || '|' || paid_method from lesson_participants where id = '$LP'")
judge "T8 after removal: withdrawal (left), cancellation (kept with its place), attendance and payment recorded" \
  "$( [ "$LS8" = left ] && [ "$CS" = "cancelled|true|true" ] && [ "$AP" = "true|20.00|cash" ] && echo yes)" "$LV $LS8 | $CX $CS | $AT $PY $AP"

# ---- T10 restoring approval through the normal path
DIRECT=$(as "$CU" "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K3', 'approved')")
judge "T10a a coach cannot write an approved row (table path, row security)" "$(echo "$DIRECT" | grep -qiE 'row-level security|violates' && echo yes)" "$DIRECT"
WD=$(as "$CU" "delete from coach_clubs where coach_id = '$C' and club_id = '$K2'"); RQ=$(as "$CU" "insert into coach_clubs (coach_id, club_id) values ('$C', '$K2')")
AP10=$(as "$OWN" "select decide_coach_club('$C', '$K2', true)"); ST10=$(db "select status from coach_clubs where coach_id = '$C' and club_id = '$K2'")
N10=$(mkl individual "$(at 17 '09:00')" 1 "$K2")
judge "T10b approval restored (coach re-applies, club approves) -> a new lesson at that club is allowed" "$( [ "$ST10" = approved ] && isid "$N10" && echo yes)" "$WD $RQ $AP10 | $ST10 | $N10"

# ---- T11 club hidden after a lesson is created (0173)
CL4=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P4', 'p4') returning id")
H=$(as "$CU" "select create_lesson('group', 'padel', $(at 18 '09:00'), 60, 4, '$K1', null, null, array['$CL4']::uuid[], 20, null)")
db "update clubs set active = false where id = '$K1'" >/dev/null
VH=$(as "$P4" "select count(*) from lessons where id = '$H' and status = 'scheduled'")
HB=$(during "$H"); UH=$(as "$CU" "$(upd "$H" 18 '10:00' 60 4 "$K1")"); HT=$(during "$H")
CH=$(as "$CU" "select cancel_lesson('$H', (select rev from lessons where id = '$H'), 'club closed')"); HS=$(db "select status || '|' || (place_club_id = '$K1') from lessons where id = '$H'")
ok "T11 club hidden after creation: lesson kept and visible; rescheduling there refused (place_unavailable); cancel works, place kept" \
  "$( [ "$VH" = 1 ] && unav "$UH" >/dev/null && [ "$HT" = "$HB" ] && [ "$HS" = "cancelled|true" ] && echo yes)" "visible=$VH | $UH | $HT | $CH $HS"

# ---- T12 both drafts together (K1 hidden, K3 never approved, K2 approved)
X1=$(mkl individual "$(at 19 '09:00')" 1 "$K1")          # hidden + approved
db "update clubs set active = false where id = '$K3'" >/dev/null
X2=$(mkl individual "$(at 19 '11:00')" 1 "$K3")          # hidden + never approved
db "update clubs set active = true where id = '$K3'" >/dev/null
X3=$(mkl individual "$(at 19 '13:00')" 1 "$K3")          # open + never approved
X4=$(mkl individual "$(at 19 '15:00')" 1 "$K2")          # open + approved
case "$CONTROL" in
  no0175) ok "T12 CONTROL no0175: closed club still refused by 0173; open+unapproved goes through" "$(unav "$X1" >/dev/null && unav "$X2" >/dev/null && isid "$X3" && echo yes)" "$X1 | $X2 | $X3" ;;
  *) ok "T12 0173+0175: closed club -> place_unavailable (reported first, approved or not); open+unapproved -> coach_not_approved; open+approved -> created" \
       "$(unav "$X1" >/dev/null && unav "$X2" >/dev/null && { [ "$CONTROL" = nolock ] || nap "$X3" >/dev/null; } && isid "$X4" && echo yes)" "$X1 | $X2 | $X3 | $X4" ;;
esac

# ---- races (lockstep): removal vs create / accept / move / reschedule, both orders
db "update clubs set active = true where id = '$K1'" >/dev/null
RMSQL="select decide_coach_club('$C', '$K2', false)::text"
race() {  # name, order (removal|lesson), lesson sql, sql true when the lesson call's effect is kept
  local name=$1 order=$2 lsql=$3 kept=$4 J W A B ST
  reapprove "$K2"
  if [ "$order" = removal ]; then J=$(LS "$OWN" "$RMSQL" "$CU" "$lsql"); else J=$(LS "$CU" "$lsql" "$OWN" "$RMSQL"); fi
  W=$(echo "$J" | jq -r .waited); A=$(echo "$J" | jq -r '.a.ok'); B=$(echo "$J" | jq -r '.b.error // .b.value')
  ST=$(db "select status from coach_clubs where coach_id = '$C' and club_id = '$K2'")
  case "$CONTROL:$order" in
    :removal) ok "$name: removal first -> the lesson call waits, then is refused" "$( [ "$W" = true ] && [ "$A" = true ] && nap "$B")" "$J" ;;
    :lesson) ok "$name: lesson first -> the removal waits, then succeeds; the lesson's change is kept" "$( [ "$W" = true ] && [ "$A" = true ] && [ "$(echo "$J" | jq -r .b.ok)" = true ] && [ "$ST" = removed ] && [ "$(db "$kept")" = t ] && echo yes)" "$J | $ST" ;;
    no0175:removal) ok "$name: CONTROL no0175 -> removal first does NOT stop the lesson call" "$( [ "$W" = false ] && ! nap "$B" >/dev/null && echo yes)" "$J" ;;
    no0175:lesson) echo "info $name (no0175): $J" ;;
    nolock:lesson) ok "$name: CONTROL nolock -> without FOR SHARE the removal does NOT wait" "$( [ "$W" = false ] && echo yes)" "$J" ;;
    nolock:removal) ok "$name: CONTROL nolock -> without FOR SHARE a removal-first lesson call is NOT stopped" "$( [ "$W" = false ] && ! nap "$B" >/dev/null && echo yes)" "$J" ;;
  esac
}
cl() { echo "select create_lesson('individual', 'padel', $(at "$1" '09:00'), 60, 1, '$K2', null, null, '{}'::uuid[], 20, null)::text"; }
race "R-create" removal "$(cl 20)" "select true"
race "R-create" lesson "$(cl 21)" "select exists (select 1 from lessons where coach_id = '$C' and place_club_id = '$K2' and lower(during) = $(at 21 '09:00') and status = 'scheduled')"
reapprove "$K2"; RQa=$(req "$P5" "$(at 22 '09:00')" "$K2"); RQb=$(req "$P6" "$(at 23 '09:00')" "$K2"); isid "$RQa" && isid "$RQb" || echo "info request fixtures: $RQa | $RQb"
race "T2 accept" removal "$(accsql "$RQa")" "select true"
race "T2 accept" lesson "$(accsql "$RQb")" "select exists (select 1 from lessons l join lesson_requests q on q.lesson_id = l.id where q.id = '$RQb' and l.place_club_id = '$K2')"
reapprove "$K2"; MV1=$(mkl individual "$(at 24 '09:00')" 1 "$K1"); MV2=$(mkl individual "$(at 25 '09:00')" 1 "$K1")
race "T3 move" removal "$(upd "$MV1" 24 '09:00' 60 1 "$K2")" "select true"
race "T3 move" lesson "$(upd "$MV2" 25 '09:00' 60 1 "$K2")" "select place_club_id = '$K2' and status = 'scheduled' from lessons where id = '$MV2'"
reapprove "$K2"; RS1=$(mkl individual "$(at 26 '09:00')" 1 "$K2"); RS2=$(mkl individual "$(at 27 '09:00')" 1 "$K2")
race "T6 reschedule" removal "$(upd "$RS1" 26 '10:00' 60 1 "$K2")" "select true"
[ -z "$CONTROL" ] && ok "T6 removal first: the lesson kept its old time" "$( [ "$(db "select to_char(lower(during) at time zone 'Asia/Beirut', 'HH24:MI') from lessons where id = '$RS1'")" = "09:00" ] && echo yes)" "$(during "$RS1")"
race "T6 reschedule" lesson "$(upd "$RS2" 27 '10:00' 60 1 "$K2")" "select to_char(lower(during) at time zone 'Asia/Beirut', 'HH24:MI') = '10:00' from lessons where id = '$RS2'"
reapprove "$K2"; P8=$(mk p8); P9=$(mk p9)
CL8=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P8', 'p8') returning id")
CL9=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P9', 'p9') returning id")
AL1=$(as "$CU" "select create_lesson('group', 'padel', $(at 28 '09:00'), 60, 4, '$K2', null, null, '{}'::uuid[], 20, null)")
AL2=$(as "$CU" "select create_lesson('group', 'padel', $(at 29 '09:00'), 60, 4, '$K2', null, null, '{}'::uuid[], 20, null)")
isid "$AL1" && isid "$AL2" || echo "info add fixtures: $AL1 | $AL2"
race "R-add participant" removal "select add_lesson_participant('$AL1', '$CL8', 20)::text" "select true"
[ -z "$CONTROL" ] && ok "R-add removal first: no participant row written" "$( [ "$(db "select count(*) from lesson_participants where lesson_id = '$AL1'")" = 0 ] && echo yes)" "$(db "select count(*) from lesson_participants where lesson_id = '$AL1'")"
race "R-add participant" lesson "select add_lesson_participant('$AL2', '$CL9', 20)::text" "select exists (select 1 from lesson_participants where lesson_id = '$AL2' and client_id = '$CL9' and status = 'in')"
echo "lesson place lifecycle${CONTROL:+ CONTROL=$CONTROL}: $pass passed, $fail failed"
[ $fail = 0 ]
