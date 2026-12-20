#!/usr/bin/env bash
# DEVELOPMENT (dev/096-coach-requests-server, Main 20 Dec): player-initiated coach booking (0163 lesson_requests) on a copy of
# club090 at s9 with 0154..0163. Local only. The contract is Aux's aux/096-coach-requests (lib/coach/requests.ts).
#   R1  a player requests a free time: the coach is told ('lesson_request', Lessons push), both see it in my_lesson_requests
#   R2  the same attempt token returns the same request; the token reused for another time is refused
#   R3  limits: one waiting request per coach per day, three waiting in all
#   R4  refusals in the app's words: own_coach, coach_time_taken (outside hours), request_in_past, bad_note, blocked,
#       age_not_confirmed, rules_not_accepted, account_suspended, not_found (group offering), coach_not_listed
#   R5  privacy: no table access for anyone signed in; another player and another coach see none of these requests
#   R6  accept: one lesson (source player) with the player as the coach's client at the offering's price; the player
#       is told and sees it in my_lessons; the request is accepted and names the lesson
#   R7  a stale accept (old revision) is refused; a second decision is refused
#   R8  two players asked for the same time: after one is accepted, accepting the other is refused (coach_time_taken)
#       and the time is no longer free (coach_free_times; a new request for it is refused)
#   R9  RACE: two accepts of two requests for the same time in two sessions at once: exactly one lesson
#   R10 RACE: the player withdraws while the coach accepts: exactly one outcome, never both
#   R11 decline with one of the app's reasons: the player is told; any other reason is refused
#   R12 expiry: past its time the request reads 'expired' and cannot be decided; expire_lesson_requests() writes it,
#       tells the player, and is not callable by a signed-in account
#   R13 an account closing or suspended withdraws its waiting requests; a blocked coach's waiting requests are declined
#   R14 withdraw: the coach is told; a second withdrawal and another player's withdrawal are refused
#   R15 free times: inside the weekly hours, minus lessons and days off; nothing for an anonymous caller
# CONTROL=noexcl  the lessons exclusion constraint is dropped                  -> R9 must FAIL
# CONTROL=nolock  decide_lesson_request reads the request without locking it   -> R10 must FAIL
#   PSQL="psql" bash supabase/tests/coaching/lesson_requests.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=coach_req; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-3]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lreq.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lreq.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = noexcl ] && { db "alter table lessons drop constraint lessons_no_overlap" >/dev/null
  [ -z "$(db "select 1 from pg_constraint where conname = 'lessons_no_overlap'")" ] && mut_ok "lessons_no_overlap dropped"; }
[ "${CONTROL:-}" = nolock ] && mutate_fn $T 'decide_lesson_request(uuid,boolean,text,integer)' \
  "select * into q from lesson_requests where id = p_request and coach_id = me for update;" "select * into q from lesson_requests where id = p_request and coach_id = me;"
mutation_required
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
# a session that holds its transaction open for $3 seconds after the statement (for the races)
held() { $PSQL -X -At -q -d $T -c "begin" -c "set local role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', true)" \
         -c "$2" -c "select pg_sleep($3)" -c "commit" 2>&1 | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^|^$' | sed 's/^ERROR: *//'; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@req.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
coach() { local p=$1 c; c=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$p', '{padel}', '{beginner}', 25, now(), true) returning id")
          as "$p" "select set_coach_hours('[{\"weekday\":0,\"start\":\"08:00\",\"end\":\"22:00\"},{\"weekday\":1,\"start\":\"08:00\",\"end\":\"22:00\"},{\"weekday\":2,\"start\":\"08:00\",\"end\":\"22:00\"},{\"weekday\":3,\"start\":\"08:00\",\"end\":\"22:00\"},{\"weekday\":4,\"start\":\"08:00\",\"end\":\"22:00\"},{\"weekday\":5,\"start\":\"08:00\",\"end\":\"22:00\"},{\"weekday\":6,\"start\":\"08:00\",\"end\":\"22:00\"}]'::jsonb)" >/dev/null
          echo "$c"; }
offer() { db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$1', '$2', 'padel', 60, 25, $3, true) returning id"; }
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }   # a day ahead and a Lebanon clock time
req() { as "$1" "select request_lesson('$2', '$3', $4, null, ${5:-null}, '${6:-$(cat /proc/sys/kernel/random/uuid)}')"; }
rev() { db "select rev from lesson_requests where id = '$1'"; }

CU=$(mk coachU); C=$(coach "$CU"); O=$(offer "$C" individual 1); OG=$(offer "$C" group 4)
CU2=$(mk coachV); C2=$(coach "$CU2"); O2=$(offer "$C2" individual 1)
P1=$(mk p1); P2=$(mk p2); P3=$(mk p3)

# ---- R1
R1=$(req "$P1" "$C" "$O" "$(at 2 '10:00')" "'first lesson, please'")
N=$(db "select count(*) || '|' || min(push_category(kind)) from notifications where profile_id = '$CU' and kind = 'lesson_request' and lesson_request_id = '$R1'")
MINE=$(as "$P1" "select role || '|' || status || '|' || coach_name || '|' || minutes from my_lesson_requests() where id = '$R1'")
TOME=$(as "$CU" "select role || '|' || status || '|' || player_name from my_lesson_requests() where id = '$R1'")
ok "R1 request sent; the coach is told (Lessons push); both see it" "$( [ "$N" = "1|lessons" ] && [ "$MINE" = "player|pending|coachU|60" ] && [ "$TOME" = "coach|pending|p1" ] && echo yes)" "$R1 | $N | $MINE | $TOME"

# ---- R2
TOK=$(cat /proc/sys/kernel/random/uuid)
A=$(req "$P2" "$C" "$O" "$(at 3 '10:00')" null "$TOK"); B=$(req "$P2" "$C" "$O" "$(at 3 '10:00')" null "$TOK"); X=$(req "$P2" "$C" "$O" "$(at 3 '12:00')" null "$TOK")
ok "R2 the same token is the same request; reused for another time refused" "$( [ -n "$A" ] && [ "$A" = "$B" ] && has "$X" request_duplicate && [ "$(db "select count(*) from lesson_requests where player_id = '$P2'")" = 1 ] && echo yes)" "$A | $B | $X"

# ---- R3
L1=$(req "$P1" "$C" "$O" "$(at 2 '14:00')")
req "$P1" "$C2" "$O2" "$(at 3 '10:00')" >/dev/null; req "$P1" "$C2" "$O2" "$(at 4 '10:00')" >/dev/null
L3=$(req "$P1" "$C2" "$O2" "$(at 5 '10:00')")
ok "R3 one per coach per day (request_limit_coach); three waiting in all (request_limit)" "$(has "$L1" request_limit_coach && has "$L3" request_limit && echo yes)" "$L1 | $L3"

# ---- R4
Y=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'young@req.test', now()) returning id")
db "update profiles set name = 'young', rules_accepted_at = now() where id = '$Y'" >/dev/null   # never confirmed 18+ (it cannot be cleared once set)
NR=$(mk norules); db "update profiles set rules_accepted_at = null where id = '$NR'" >/dev/null
SU=$(mk suspended); db "insert into account_suspensions (profile_id, reason) values ('$SU', 'test')" >/dev/null
BL=$(mk blocked); db "insert into player_blocks (blocker_id, blocked_id) values ('$CU', '$BL')" >/dev/null
CU3=$(mk coachW); C3=$(coach "$CU3"); O3=$(offer "$C3" individual 1); db "update coaches set active = false where id = '$C3'" >/dev/null
E1=$(req "$CU" "$C" "$O" "$(at 6 '10:00')"); E2=$(req "$P3" "$C" "$O" "$(at 6 '23:00')"); E3=$(req "$P3" "$C" "$O" "now() - interval '1 hour'")
E4=$(req "$P3" "$C" "$O" "$(at 6 '10:00')" "repeat('x', 301)"); E5=$(req "$BL" "$C" "$O" "$(at 6 '10:00')"); E6=$(req "$Y" "$C" "$O" "$(at 6 '10:00')")
E7=$(req "$NR" "$C" "$O" "$(at 6 '10:00')"); E8=$(req "$SU" "$C" "$O" "$(at 6 '10:00')"); E9=$(req "$P3" "$C" "$OG" "$(at 6 '10:00')"); E10=$(req "$P3" "$C3" "$O3" "$(at 6 '10:00')")
ok "R4 refusals: own_coach, coach_time_taken, request_in_past, bad_note, blocked, age_not_confirmed, rules_not_accepted, account_suspended, not_found, coach_not_listed" \
   "$(has "$E1" own_coach && has "$E2" coach_time_taken && has "$E3" request_in_past && has "$E4" bad_note && has "$E5" blocked && has "$E6" age_not_confirmed \
      && has "$E7" rules_not_accepted && has "$E8" account_suspended && has "$E9" not_found && has "$E10" coach_not_listed && echo yes)" "$E1|$E2|$E3|$E4|$E5|$E6|$E7|$E8|$E9|$E10"

# ---- R5
T1=$(as "$P1" "select count(*) from lesson_requests"); OTH=$(as "$P3" "select count(*) from my_lesson_requests()"); OTC=$(as "$CU3" "select count(*) from my_lesson_requests()")
ANON=$($PSQL -X -At -q -d $T -c "set role anon" -c "select count(*) from my_lesson_requests()" 2>&1 | tail -1)
ok "R5 no table access; another player and another coach see none; anonymous refused" "$(has "$T1" "permission denied" && [ "$OTH/$OTC" = "0/0" ] && has "$ANON" "permission denied" && echo yes)" "$T1 | $OTH/$OTC | $ANON"

# ---- R6
LID=$(as "$CU" "select decide_lesson_request('$R1', true, null, $(rev "$R1"))")
L=$(db "select l.source || '|' || l.status || '|' || lp.price_usd || '|' || (cc.profile_id = '$P1') from lessons l join lesson_participants lp on lp.lesson_id = l.id join coach_clients cc on cc.id = lp.client_id where l.id = '$LID'")
SEE=$(as "$P1" "select count(*) from my_lessons(now() - interval '1 day') x where (to_jsonb(x)->>'id' = '$LID' or to_jsonb(x)->>'lesson_id' = '$LID')")
TOLD=$(db "select count(*) from notifications where profile_id = '$P1' and kind = 'lesson_update' and lesson_id = '$LID'")
ST=$(db "select status || '|' || (lesson_id = '$LID') from lesson_requests where id = '$R1'")
ok "R6 accepted: lesson (source player) with the player as client at 25; told; in my_lessons; request names it" \
   "$( [ "$L" = "player|scheduled|25.00|true" ] && [ "$SEE" = 1 ] && [ "$TOLD" = 1 ] && [ "$ST" = "accepted|true" ] && echo yes)" "$LID | $L | $SEE | $TOLD | $ST"

# ---- R7
R7=$(req "$P2" "$C" "$O" "$(at 4 '09:00')"); RV=$(rev "$R7")
S1=$(as "$CU" "select decide_lesson_request('$R7', true, null, $((RV + 5)))")
S2=$(as "$CU" "select decide_lesson_request('$R1', true, null, $(rev "$R1"))")
ok "R7 a stale accept refused (stale_request); a second decision refused (request_not_pending)" "$(has "$S1" stale_request && has "$S2" request_not_pending && echo yes)" "$S1 | $S2"

# ---- R8
QA=$(req "$P3" "$C" "$O" "$(at 7 '10:00')"); QB=$(req "$P2" "$C" "$O" "$(at 7 '10:30')")
as "$CU" "select decide_lesson_request('$QA', true, null, $(rev "$QA"))" >/dev/null
SB=$(as "$CU" "select decide_lesson_request('$QB', true, null, $(rev "$QB"))")
FREE=$(as "$P3" "select count(*) from coach_free_times('$C', null, current_date + 7, 1) where tstzrange(starts_at, ends_at) && tstzrange($(at 7 '10:00'), $(at 7 '11:00'))")
NEW=$(req "$NR" "$C" "$O" "$(at 7 '10:15')"); db "update profiles set rules_accepted_at = now() where id = '$NR'" >/dev/null; NEW=$(req "$NR" "$C" "$O" "$(at 7 '10:15')")
ok "R8 the second accept for the same time refused (coach_time_taken); the time is no longer free; a new request for it refused" \
   "$(has "$SB" coach_time_taken && [ "$FREE" = 0 ] && has "$NEW" coach_time_taken && [ "$(db "select status from lesson_requests where id = '$QB'")" = pending ] && echo yes)" "$SB | $FREE | $NEW"

# ---- R9: two accepts at once (two requests for overlapping times, same coach)
P4=$(mk p4); P5=$(mk p5)
RA=$(req "$P4" "$C" "$O" "$(at 8 '16:00')"); RB=$(req "$P5" "$C" "$O" "$(at 8 '16:30')")
( held "$CU" "select decide_lesson_request('$RA', true, null, $(rev "$RA"))" 2 > /tmp/lreq.a ) &
sleep 0.5
( held "$CU" "select decide_lesson_request('$RB', true, null, $(rev "$RB"))" 0 > /tmp/lreq.b ) &
wait
NL=$(db "select count(*) from lessons where coach_id = '$C' and status <> 'cancelled' and during && tstzrange($(at 8 '16:00'), $(at 8 '17:30'))")
ok "R9 RACE two accepts at once: exactly one lesson; the other told coach_time_taken" "$( [ "$NL" = 1 ] && grep -q coach_time_taken /tmp/lreq.a /tmp/lreq.b && echo yes)" "$NL | $(tr '\n' ' ' < /tmp/lreq.a) | $(tr '\n' ' ' < /tmp/lreq.b)"

# ---- R10: the player withdraws while the coach accepts
P6=$(mk p6); RW=$(req "$P6" "$C" "$O" "$(at 9 '18:00')"); RVW=$(rev "$RW")
( held "$P6" "select withdraw_lesson_request('$RW')" 2 > /tmp/lreq.w ) &
sleep 0.5
( held "$CU" "select decide_lesson_request('$RW', true, null, $RVW)" 0 > /tmp/lreq.c ) &
wait
OUT=$(db "select status || '|' || (lesson_id is null) from lesson_requests where id = '$RW'")
NL2=$(db "select count(*) from lessons where coach_id = '$C' and status <> 'cancelled' and during && tstzrange($(at 9 '18:00'), $(at 9 '19:00'))")
ok "R10 RACE withdraw vs accept: exactly one outcome (withdrawn, no lesson; the accept refused)" "$( [ "$OUT" = "withdrawn|true" ] && [ "$NL2" = 0 ] && grep -qE "request_not_pending|stale_request" /tmp/lreq.c && echo yes)" "$OUT | $NL2 | $(tr '\n' ' ' < /tmp/lreq.c)"

# ---- R11
R11=$(req "$P5" "$C" "$O" "$(at 10 '10:00')")
BAD=$(as "$CU" "select decide_lesson_request('$R11', false, 'you are rude', $(rev "$R11"))")
as "$CU" "select decide_lesson_request('$R11', false, 'Fully booked', $(rev "$R11"))" >/dev/null
D=$(db "select status || '|' || decline_reason from lesson_requests where id = '$R11'"); DT=$(db "select count(*) from notifications where profile_id = '$P5' and kind = 'lesson_request_update' and lesson_request_id = '$R11'")
ok "R11 decline with the app's reason: the player is told; another reason refused (bad_reason)" "$(has "$BAD" bad_reason && [ "$D" = "declined|Fully booked" ] && [ "$DT" = 1 ] && echo yes)" "$BAD | $D | $DT"

# ---- R12
R12=$(req "$P4" "$C" "$O" "$(at 11 '10:00')"); db "update lesson_requests set expires_at = now() - interval '1 minute' where id = '$R12'" >/dev/null
RD=$(as "$P4" "select status from my_lesson_requests() where id = '$R12'")
X12=$(as "$CU" "select decide_lesson_request('$R12', true, null, $(rev "$R12"))")
R12b=$(req "$P5" "$C" "$O" "$(at 11 '12:00')"); db "update lesson_requests set expires_at = now() - interval '1 minute' where id = '$R12b'" >/dev/null
NOT=$(as "$P5" "select expire_lesson_requests()"); EX=$(db "select expire_lesson_requests()")
ET=$(db "select status from lesson_requests where id = '$R12b'"); EN=$(db "select count(*) from notifications where profile_id = '$P5' and lesson_request_id = '$R12b' and body like '%no answer in time%'")
ok "R12 expired: read as expired, cannot be accepted; the tick writes it and tells the player; not callable when signed in" \
   "$( [ "$RD" = expired ] && has "$X12" request_not_pending && has "$NOT" "permission denied" && [ "$EX" -ge 1 ] && [ "$ET" = expired ] && [ "$EN" = 1 ] && echo yes)" "$RD | $X12 | $NOT | $EX | $ET | $EN"

# ---- R13
P7=$(mk p7); R13=$(req "$P7" "$C" "$O" "$(at 12 '10:00')")
db "insert into account_deletions (subject_id, requested_via, status) values ('$P7', 'app', 'requested')" >/dev/null 2>&1
W13=$(db "select status from lesson_requests where id = '$R13'")
P8=$(mk p8); R13s=$(req "$P8" "$C" "$O" "$(at 12 '12:00')"); db "insert into account_suspensions (profile_id, reason) values ('$P8', 'test')" >/dev/null
S13=$(db "select status from lesson_requests where id = '$R13s'")
P9=$(mk p9); R13c=$(req "$P9" "$C2" "$O2" "$(at 12 '10:00')"); db "update coaches set blocked_at = now(), block_reason = 'test' where id = '$C2'" >/dev/null
B13=$(db "select status || '|' || decline_reason from lesson_requests where id = '$R13c'")
ok "R13 closing and suspension withdraw waiting requests; a blocked coach's waiting requests are declined" "$( [ "$W13|$S13" = "withdrawn|withdrawn" ] && [ "$B13" = "declined|Coach unavailable" ] && echo yes)" "$W13 | $S13 | $B13"

# ---- R14
P10=$(mk p10); R14=$(req "$P10" "$C" "$O" "$(at 13 '10:00')")
OTHER=$(as "$P3" "select withdraw_lesson_request('$R14')"); as "$P10" "select withdraw_lesson_request('$R14')" >/dev/null; AGAIN=$(as "$P10" "select withdraw_lesson_request('$R14')")
CT=$(db "select count(*) from notifications where profile_id = '$CU' and lesson_request_id = '$R14' and body like '%withdrew%'")
ok "R14 withdraw: the coach is told; another player's and a second withdrawal refused" "$(has "$OTHER" not_found && has "$AGAIN" request_not_pending && [ "$CT" = 1 ] && echo yes)" "$OTHER | $AGAIN | $CT"

# ---- R15
db "insert into availability_exceptions (coach_id, club_id, date, available) values ('$C', null, current_date + 14, false)" >/dev/null
OFF=$(as "$P3" "select count(*) from coach_free_times('$C', null, current_date + 14, 1)")
IN=$(as "$P3" "select bool_and((starts_at at time zone 'Asia/Beirut')::time >= '08:00' and (ends_at at time zone 'Asia/Beirut')::time <= '22:00' and ends_at > now()) from coach_free_times('$C', null, current_date + 1, 7)")
GAP=$(as "$P3" "select count(*) from coach_free_times('$C', null, current_date + 2, 1) where tstzrange(starts_at, ends_at) && (select during from lessons where id = '$LID')")
AN=$($PSQL -X -At -q -d $T -c "set role anon" -c "select count(*) from coach_free_times('$C', null, current_date, 7)" 2>&1 | tail -1)
ok "R15 free times: none on a day off; inside the hours and in the future; minus lessons; anonymous refused" "$( [ "$OFF" = 0 ] && [ "$IN" = t ] && [ "$GAP" = 0 ] && has "$AN" "permission denied" && echo yes)" "$OFF | $IN | $GAP | $AN"

echo "lesson requests (development): $pass passed, $fail failed"
[ "$fail" = 0 ]
