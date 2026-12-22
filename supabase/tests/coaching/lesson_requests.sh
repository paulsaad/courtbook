#!/usr/bin/env bash
# DEVELOPMENT (dev/096-coach-requests-server, Main 20 Dec): player-initiated coach booking (0163 lesson_requests) on a copy of
# club090 at s9 with 0154..0163. Local only. The contract is Aux's aux/096-coach-requests (lib/coach/requests.ts).
#   R1  a player requests a free time: the coach is told ('lesson_request', Lessons push), both see it in my_lesson_requests
#   R2  the same attempt token returns the same request; the token reused for another time is refused
#   R3  limits: one pending request between a player and a coach; three pending in all; repeated requests slowed
#       (3 to the same coach and 10 in all per 24 h, withdrawn ones included: slow_down)
#   R4  refusals in the app's words: own_coach, coach_time_taken (outside hours), request_in_past, bad_note, blocked,
#       age_not_confirmed, rules_not_accepted, account_suspended, group_not_requestable, coach_not_listed
#   R5  privacy: no table access for anyone signed in; another player and another coach see none of these requests
#   R6  accept: one lesson (source player) with the player as the coach's client at the offering's price; the player
#       is told and sees it in my_lessons; the request is accepted and names the lesson
#   R7  a stale accept (old revision) is refused; a second decision is refused
#   R8  two players asked for the same time: after one is accepted, accepting the other is refused (lesson_overlap)
#       and the time is no longer free (coach_free_times; a new request for it is refused)
#   R9  RACE: two accepts of two requests for the same time in two sessions at once: exactly one lesson
#   R10 RACE: the player withdraws while the coach accepts: exactly one outcome, never both
#   R11 decline with one of the app's reasons: the player is told; any other reason is refused
#   R12 expiry: past its time the request reads 'expired' and cannot be decided; expire_lesson_requests() writes it,
#       tells the player, and is not callable by a signed-in account; expires_at = least(sent + 24 h, start)
#   R13 an account closing or suspended withdraws its waiting requests; a blocked coach's waiting requests are declined
#   R14 withdraw: the coach is told; a second withdrawal and another player's withdrawal are refused
#   R15 free times: inside the weekly hours, minus lessons and days off; nothing for an anonymous caller
#   R16 overlapping lessons of different durations (30, 60, 90 min): every overlapping accept refused (lesson_overlap),
#       back-to-back and inside-a-gap accepts allowed; never two overlapping lessons
#   R17 expired requests: 24 h after sending, and at the lesson's start (expiry later than the start): both refused
#       (request_expired) for accept and for withdraw, and written 'expired'
#   R18 changed coach availability: a day off, or weekly hours that no longer cover the time, refuse the accept
#       (availability_changed); restored hours allow it; a request outside the new hours is refused (coach_time_taken)
#   R19 unauthorized acceptance: another coach (not_found), the requesting player and any non-coach (not_a_coach), an
#       administrator who is not the coach (not_a_coach), a blocked coach (forbidden), anonymous (permission denied);
#       the request stays pending and no lesson exists
#   R20 RACE the same attempt three times at once (one token): one request, all three answered with its id (CR-1: never
#       a misleading request_limit_coach)
#   R21 RACE three sends at once by a player with 2 pending, to 3 coaches: exactly one created, two request_limit; 3 pending
#   R22 RACE three sends at once to one coach (different tokens): exactly one pending, two request_limit_coach
#   R23 RACE rolling limits: 9 sent in 24 h then 3 at once -> one created, two slow_down; 2 sent to a coach in 24 h then
#       2 at once to that coach -> one created, one refused; never more than 10 / 3 in 24 h
#   R24 RACE repeated acceptance: three accepts of one request at once, then a fourth: one lesson, one participant, one
#       notice; every other accept refused with request_not_pending or stale_request (never lesson_overlap)
#   CR-3 (Paul, 21 Dec: one player never has two confirmed lessons at once, whatever the coaches; Aux's aux/096-cr3):
#   R25 RACE two coaches accept the same player's overlapping requests at once (5 rounds): one lesson each round; the
#       other refused client_time_taken with its lesson, participant, client row, request and notices unchanged
#   R26 partial, inner, outer and identical overlaps refused; back-to-back allowed; cancelled frees the time;
#       request_lesson refuses a time the player already has (player_time_taken), waiting requests elsewhere allowed
#   R27 every path: create_lesson (rolled back whole), add_lesson_participant, update_lesson (move onto the player's
#       other lesson), restoring a cancelled lesson, linking a client (link_time_taken, unlinked after); a direct write
#       with the trigger off is still refused by the exclusion constraint
#   R28 RACE lock order: two coaches create group lessons listing the same two players in opposite orders, and move
#       group lessons sharing them, at the same moment (15 rounds each): no deadlock, every call whole
#   R30 account deletion leaves no orphan: a deleted player's occupancy is cleared and requests gone; a deleted coach's
#       requests gone; the player's other occupancy intact; the constraint still holds
#   R29 the occupancy columns cannot be forged: a participant row's player_id/player_during always follow its client
#       and lesson
# CONTROL=noplayerlock the participant trigger takes no player lock          -> R25 must FAIL (raw constraint error)
# CONTROL=noplayerexcl the trigger's check and the constraint are both removed -> R25, R26, R27 must FAIL
# CONTROL=nosortlock create_lesson does not pre-lock players in id order      -> R28 may FAIL (deadlock; timing-dependent)
# CONTROL=noexcl  the lessons exclusion constraint is dropped                  -> R9 and R16 must FAIL
# CONTROL=noavail decide_lesson_request skips the availability re-check       -> R18 must FAIL
# CONTROL=noexpiry decide_lesson_request skips the expiry re-check            -> R17 must FAIL
# CONTROL=nolock  decide_lesson_request reads the request without locking it   -> R10 and R24 must FAIL
# CONTROL=tokenfirst request_lesson reads the token before the player's lock (the CR-1 order) -> R20 must FAIL
# CONTROL=noreqlock  request_lesson takes no player lock                       -> R21 and R23 must FAIL
#   PSQL="psql" bash supabase/tests/coaching/lesson_requests.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=coach_req; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lreq.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lreq.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = noexcl ] && { db "alter table lessons drop constraint lessons_no_overlap" >/dev/null
  [ -z "$(db "select 1 from pg_constraint where conname = 'lessons_no_overlap'")" ] && mut_ok "lessons_no_overlap dropped"; }
[ "${CONTROL:-}" = noavail ] && mutate_fn $T 'decide_lesson_request(uuid,boolean,text,integer)' \
  "  then raise exception 'availability_changed'; end if;" "  then null; end if;"
[ "${CONTROL:-}" = noexpiry ] && mutate_fn $T 'decide_lesson_request(uuid,boolean,text,integer)' \
  "if q.status = 'pending' and (q.expires_at <= now() or lower(q.during) <= now()) then" "if false then"
[ "${CONTROL:-}" = nolock ] && mutate_fn $T 'decide_lesson_request(uuid,boolean,text,integer)' \
  "select * into q from lesson_requests where id = p_request and coach_id = me for update;" "select * into q from lesson_requests where id = p_request and coach_id = me;"
[ "${CONTROL:-}" = tokenfirst ] && mutate_fn $T 'request_lesson(uuid,uuid,timestamptz,uuid,text,uuid)' \
  "  perform pg_advisory_xact_lock(hashtextextended('matchslot:lesson-request:' || me::text, 0));
  -- the same attempt again (double tap, retry after a lost answer) is the same request
  select * into prev from lesson_requests where player_id = me and token = p_token;
  if found then
    if prev.coach_id = p_coach and prev.offering_id is not distinct from p_offering and lower(prev.during) = p_start then return prev.id; end if;
    raise exception 'request_duplicate';
  end if;" \
  "  select * into prev from lesson_requests where player_id = me and token = p_token;
  if found then
    if prev.coach_id = p_coach and prev.offering_id is not distinct from p_offering and lower(prev.during) = p_start then return prev.id; end if;
    raise exception 'request_duplicate';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('matchslot:lesson-request:' || me::text, 0));"
[ "${CONTROL:-}" = noreqlock ] && mutate_fn $T 'request_lesson(uuid,uuid,timestamptz,uuid,text,uuid)' \
  "  perform pg_advisory_xact_lock(hashtextextended('matchslot:lesson-request:' || me::text, 0));" "  null;"
[ "${CONTROL:-}" = noplayerlock ] && mutate_fn $T lesson_participants_occupancy \
  "    perform pg_advisory_xact_lock(hashtextextended('matchslot:player-lessons:' || who::text, 0));
    if exists" "    if exists"
[ "${CONTROL:-}" = noplayerexcl ] && { mutate_fn $T lesson_participants_occupancy "then raise exception 'client_time_taken'; end if;" "then null; end if;"
  db "alter table lesson_participants drop constraint lesson_participants_player_no_overlap" >/dev/null; }
[ "${CONTROL:-}" = nosortlock ] && mutate_fn $T lesson_lock_players "  loop
    perform pg_advisory_xact_lock" "  loop
    perform 1; perform pg_advisory_xact_lock" >/dev/null && mutate_fn $T 'create_lesson(text,text,timestamp with time zone,integer,integer,uuid,text,uuid,uuid[],numeric,text)' \
  "  perform lesson_lock_players(p_clients);" "  perform 1;"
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
offer() { db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$1', '$2', 'padel', ${4:-60}, 25, $3, true) returning id"; }
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }   # a day ahead and a Lebanon clock time
req() { as "$1" "select request_lesson('$2', '$3', $4, null, ${5:-null}, '${6:-$(cat /proc/sys/kernel/random/uuid)}')"; }
rev() { db "select rev from lesson_requests where id = '$1'"; }

CU=$(mk coachU); C=$(coach "$CU"); O=$(offer "$C" individual 1); OG=$(offer "$C" group 4); O30=$(offer "$C" individual 1 30); O90=$(offer "$C" individual 1 90)
CU2=$(mk coachV); C2=$(coach "$CU2"); O2=$(offer "$C2" individual 1)
CU4=$(mk coachX); C4=$(coach "$CU4"); O4=$(offer "$C4" individual 1)
CU5=$(mk coachY); C5=$(coach "$CU5"); O5=$(offer "$C5" individual 1)
P1=$(mk p1); P2=$(mk p2); P3=$(mk p3)
lessons_overlapping() { db "select count(*) from lessons a join lessons b on a.coach_id = b.coach_id and a.id < b.id and a.during && b.during where a.status <> 'cancelled' and b.status <> 'cancelled'"; }
acc() { as "$1" "select decide_lesson_request('$2', true, null, $(rev "$2"))"; }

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
as "$P2" "select withdraw_lesson_request('$A')" >/dev/null

# ---- R3
PL=$(mk plimit)
L0=$(req "$PL" "$C" "$O" "$(at 2 '15:00')"); LPAIR=$(req "$PL" "$C" "$O" "$(at 5 '15:00')")
req "$PL" "$C2" "$O2" "$(at 3 '10:00')" >/dev/null; req "$PL" "$C4" "$O4" "$(at 4 '10:00')" >/dev/null
L3=$(req "$PL" "$C5" "$O5" "$(at 5 '10:00')")
PS=$(mk pslow); S1=$(req "$PS" "$C5" "$O5" "$(at 6 '09:00')"); as "$PS" "select withdraw_lesson_request('$S1')" >/dev/null
S2=$(req "$PS" "$C5" "$O5" "$(at 6 '10:00')"); as "$PS" "select withdraw_lesson_request('$S2')" >/dev/null
S3=$(req "$PS" "$C5" "$O5" "$(at 6 '11:00')"); as "$PS" "select withdraw_lesson_request('$S3')" >/dev/null
S4=$(req "$PS" "$C5" "$O5" "$(at 6 '12:00')")
PS2=$(mk pslow2); for i in $(seq 1 10); do db "insert into lesson_requests (coach_id, player_id, offering_id, sport, minutes, price_usd, during, token, expires_at, status)
  values ('$C4', '$PS2', '$O4', 'padel', 60, 25, tstzrange($(at 20 '08:00') + interval '$i hours', $(at 20 '09:00') + interval '$i hours'), gen_random_uuid(), now() + interval '1 day', 'withdrawn')" >/dev/null; done
S10=$(req "$PS2" "$C2" "$O2" "$(at 6 '12:00')")
ok "R3 one pending per player and coach (request_limit_coach); 3 pending in all (request_limit); repeats slowed (slow_down: 4th to one coach, 11th in all)" \
   "$(has "$LPAIR" request_limit_coach && has "$L3" request_limit && has "$S4" slow_down && has "$S10" slow_down && echo yes)" "$LPAIR | $L3 | $S4 | $S10"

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
ok "R4 refusals: own_coach, coach_time_taken, request_in_past, bad_note, blocked, age_not_confirmed, rules_not_accepted, account_suspended, group_not_requestable, coach_not_listed" \
   "$(has "$E1" own_coach && has "$E2" coach_time_taken && has "$E3" request_in_past && has "$E4" bad_note && has "$E5" blocked && has "$E6" age_not_confirmed \
      && has "$E7" rules_not_accepted && has "$E8" account_suspended && has "$E9" group_not_requestable && has "$E10" coach_not_listed && echo yes)" "$E1|$E2|$E3|$E4|$E5|$E6|$E7|$E8|$E9|$E10"
db "update profiles set rules_accepted_at = now() where id = '$NR'" >/dev/null

# ---- R5
T1=$(as "$P1" "select count(*) from lesson_requests"); OTH=$(as "$P3" "select count(*) from my_lesson_requests()"); OTC=$(as "$CU3" "select count(*) from my_lesson_requests()")
ANON=$($PSQL -X -At -q -d $T -c "set role anon" -c "select count(*) from my_lesson_requests()" 2>&1 | tail -1)
ok "R5 no table access; another player and another coach see none; anonymous refused" "$(has "$T1" "permission denied" && [ "$OTH/$OTC" = "0/0" ] && has "$ANON" "permission denied" && echo yes)" "$T1 | $OTH/$OTC | $ANON"

# ---- R6
LID=$(acc "$CU" "$R1")
L=$(db "select l.source || '|' || l.status || '|' || lp.price_usd || '|' || (cc.profile_id = '$P1') from lessons l join lesson_participants lp on lp.lesson_id = l.id join coach_clients cc on cc.id = lp.client_id where l.id = '$LID'")
SEE=$(as "$P1" "select count(*) from my_lessons(now() - interval '1 day') x where to_jsonb(x)->>'lesson_id' = '$LID'")
TOLD=$(db "select count(*) from notifications where profile_id = '$P1' and kind = 'lesson_update' and lesson_id = '$LID'")
ST=$(db "select status || '|' || (lesson_id = '$LID') from lesson_requests where id = '$R1'")
ok "R6 accepted: lesson (source player) with the player as client at 25; told; in my_lessons; request names it" \
   "$( [ "$L" = "player|scheduled|25.00|true" ] && [ "$SEE" = 1 ] && [ "$TOLD" = 1 ] && [ "$ST" = "accepted|true" ] && echo yes)" "$LID | $L | $SEE | $TOLD | $ST"

# ---- R7
P7a=$(mk p7a); R7=$(req "$P7a" "$C" "$O" "$(at 4 '09:00')"); RV=$(rev "$R7")
S1=$(as "$CU" "select decide_lesson_request('$R7', true, null, $((RV + 5)))")
S2=$(acc "$CU" "$R1")
ok "R7 a stale accept refused (stale_request); a second decision refused (request_not_pending)" "$(has "$S1" stale_request && has "$S2" request_not_pending && echo yes)" "$S1 | $S2"

# ---- R8
P8a=$(mk p8a); P8b=$(mk p8b)
QA=$(req "$P8a" "$C" "$O" "$(at 7 '10:00')"); QB=$(req "$P8b" "$C" "$O" "$(at 7 '10:30')")
acc "$CU" "$QA" >/dev/null; SB=$(acc "$CU" "$QB")
FREE=$(as "$P3" "select count(*) from coach_free_times('$C', null, current_date + 7, 1) where tstzrange(starts_at, ends_at) && tstzrange($(at 7 '10:00'), $(at 7 '11:00'))")
P8c=$(mk p8c); NEW=$(req "$P8c" "$C" "$O" "$(at 7 '10:15')")
ok "R8 the second accept for the same time refused (lesson_overlap); the time is no longer free; a new request for it refused" \
   "$(has "$SB" lesson_overlap && [ "$FREE" = 0 ] && has "$NEW" coach_time_taken && [ "$(db "select status from lesson_requests where id = '$QB'")" = pending ] && echo yes)" "$SB | $FREE | $NEW"

# ---- R9: two accepts at once (two requests for overlapping times, same coach)
P4=$(mk p4); P5=$(mk p5)
RA=$(req "$P4" "$C" "$O" "$(at 8 '16:00')"); RB=$(req "$P5" "$C" "$O" "$(at 8 '16:30')")
( held "$CU" "select decide_lesson_request('$RA', true, null, $(rev "$RA"))" 2 > /tmp/lreq.a ) &
sleep 0.5
( held "$CU" "select decide_lesson_request('$RB', true, null, $(rev "$RB"))" 0 > /tmp/lreq.b ) &
wait
NL=$(db "select count(*) from lessons where coach_id = '$C' and status <> 'cancelled' and during && tstzrange($(at 8 '16:00'), $(at 8 '17:30'))")
ok "R9 RACE two accepts at once: exactly one lesson; the other told lesson_overlap" "$( [ "$NL" = 1 ] && grep -q lesson_overlap /tmp/lreq.a /tmp/lreq.b && echo yes)" "$NL | $(tr '\n' ' ' < /tmp/lreq.a) | $(tr '\n' ' ' < /tmp/lreq.b)"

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
P11=$(mk p11); R11=$(req "$P11" "$C" "$O" "$(at 10 '10:00')")
BAD=$(as "$CU" "select decide_lesson_request('$R11', false, 'you are rude', $(rev "$R11"))")
as "$CU" "select decide_lesson_request('$R11', false, 'Fully booked', $(rev "$R11"))" >/dev/null
D=$(db "select status || '|' || decline_reason from lesson_requests where id = '$R11'"); DT=$(db "select count(*) from notifications where profile_id = '$P11' and kind = 'lesson_request_update' and lesson_request_id = '$R11'")
ok "R11 decline with the app's reason: the player is told; another reason refused (bad_reason)" "$(has "$BAD" bad_reason && [ "$D" = "declined|Fully booked" ] && [ "$DT" = 1 ] && echo yes)" "$BAD | $D | $DT"

# ---- R12
P12=$(mk p12); R12=$(req "$P12" "$C" "$O" "$(at 11 '10:00')")
EXP=$(db "select abs(extract(epoch from expires_at - (created_at + interval '24 hours'))) < 5 from lesson_requests where id = '$R12'")
# under 24 h ahead: expires at its start. The start is chosen from the clock (day + 1 at 10:00 is MORE than 24 h ahead
# when the suite runs before 08:00 UTC: CI run 50938149650 at 00:46Z), always 2-14 h ahead, inside the coach's 08:00-22:00
SOON="(case when extract(hour from now() at time zone 'Asia/Beirut') < 8 then (now() at time zone 'Asia/Beirut')::date + time '10:00'
            when extract(hour from now() at time zone 'Asia/Beirut') < 20 then date_trunc('hour', now() at time zone 'Asia/Beirut') + interval '2 hours'
            else (now() at time zone 'Asia/Beirut')::date + 1 + time '10:00' end) at time zone 'Asia/Beirut'"
P12s=$(mk p12s); R12s=$(req "$P12s" "$C" "$O" "$SOON")
EXS=$(db "select expires_at = lower(during) from lesson_requests where id = '$R12s'")
db "update lesson_requests set expires_at = now() - interval '1 minute' where id = '$R12'" >/dev/null
RD=$(as "$P12" "select status from my_lesson_requests() where id = '$R12'")
P12b=$(mk p12b); R12b=$(req "$P12b" "$C" "$O" "$(at 11 '12:00')"); db "update lesson_requests set expires_at = now() - interval '1 minute' where id = '$R12b'" >/dev/null
NOT=$(as "$P12b" "select expire_lesson_requests()"); EX=$(db "select expire_lesson_requests()")
ET=$(db "select status from lesson_requests where id = '$R12b'"); EN=$(db "select count(*) from notifications where profile_id = '$P12b' and lesson_request_id = '$R12b' and body like '%no answer in time%'")
ok "R12 expiry: least(sent + 24 h, start); read as expired; the tick writes it and tells the player; not callable when signed in" \
   "$( [ "$EXP" = t ] && [ "$EXS" = t ] && [ "$RD" = expired ] && has "$NOT" "permission denied" && [ "$EX" -ge 1 ] && [ "$ET" = expired ] && [ "$EN" = 1 ] && echo yes)" "$EXP | $EXS | $RD | $NOT | $EX | $ET | $EN"

# ---- R13
P13=$(mk p13); R13=$(req "$P13" "$C" "$O" "$(at 12 '10:00')")
db "insert into account_deletions (subject_id, requested_via, status) values ('$P13', 'app', 'requested')" >/dev/null 2>&1
W13=$(db "select status from lesson_requests where id = '$R13'")
P13s=$(mk p13s); R13s=$(req "$P13s" "$C" "$O" "$(at 12 '12:00')"); db "insert into account_suspensions (profile_id, reason) values ('$P13s', 'test')" >/dev/null
S13=$(db "select status from lesson_requests where id = '$R13s'")
CU6=$(mk coachZ); C6=$(coach "$CU6"); O6=$(offer "$C6" individual 1)
P13c=$(mk p13c); R13c=$(req "$P13c" "$C6" "$O6" "$(at 12 '10:00')"); db "update coaches set blocked_at = now(), block_reason = 'test' where id = '$C6'" >/dev/null
B13=$(db "select status || '|' || decline_reason from lesson_requests where id = '$R13c'")
ok "R13 closing and suspension withdraw pending requests; a blocked coach's pending requests are declined" "$( [ "$W13|$S13" = "withdrawn|withdrawn" ] && [ "$B13" = "declined|Coach unavailable" ] && echo yes)" "$W13 | $S13 | $B13"

# ---- R14
P14=$(mk p14); R14=$(req "$P14" "$C" "$O" "$(at 13 '10:00')")
OTHER=$(as "$P3" "select withdraw_lesson_request('$R14')"); as "$P14" "select withdraw_lesson_request('$R14')" >/dev/null; AGAIN=$(as "$P14" "select withdraw_lesson_request('$R14')")
CT=$(db "select count(*) from notifications where profile_id = '$CU' and lesson_request_id = '$R14' and body like '%withdrew%'")
ok "R14 withdraw: the coach is told; another player's and a second withdrawal refused" "$(has "$OTHER" not_found && has "$AGAIN" request_not_pending && [ "$CT" = 1 ] && echo yes)" "$OTHER | $AGAIN | $CT"

# ---- R15
db "insert into availability_exceptions (coach_id, club_id, date, available) values ('$C', null, current_date + 14, false)" >/dev/null
OFF=$(as "$P3" "select count(*) from coach_free_times('$C', null, current_date + 14, 1)")
IN=$(as "$P3" "select bool_and((starts_at at time zone 'Asia/Beirut')::time >= '08:00' and (ends_at at time zone 'Asia/Beirut')::time <= '22:00' and ends_at > now()) from coach_free_times('$C', null, current_date + 1, 7)")
GAP=$(as "$P3" "select count(*) from coach_free_times('$C', null, current_date + 2, 1) where tstzrange(starts_at, ends_at) && (select during from lessons where id = '$LID')")
AN=$($PSQL -X -At -q -d $T -c "set role anon" -c "select count(*) from coach_free_times('$C', null, current_date, 7)" 2>&1 | tail -1)
ok "R15 free times: none on a day off; inside the hours and in the future; minus lessons; anonymous refused" "$( [ "$OFF" = 0 ] && [ "$IN" = t ] && [ "$GAP" = 0 ] && has "$AN" "permission denied" && echo yes)" "$OFF | $IN | $GAP | $AN"

# ---- R16: lessons of different durations on one coach (day +15): 60 at 14:00, then 90/30/60 requests around it
pl() { mk "d$1"; }
Da=$(pl a); Db=$(pl b); Dc=$(pl c); Dd=$(pl d); De=$(pl e); Df=$(pl f)
QA=$(req "$Da" "$C" "$O" "$(at 15 '14:00')")          # 60: 14:00-15:00
QB=$(req "$Db" "$C" "$O90" "$(at 15 '13:00')")        # 90: 13:00-14:30  overlaps the start
QC=$(req "$Dc" "$C" "$O30" "$(at 15 '14:30')")        # 30: 14:30-15:00  inside
QD=$(req "$Dd" "$C" "$O90" "$(at 15 '14:45')")        # 90: 14:45-16:15  overlaps the end
QE=$(req "$De" "$C" "$O" "$(at 15 '15:00')")          # 60: 15:00-16:00  back to back (allowed)
QF=$(req "$Df" "$C" "$O30" "$(at 15 '13:30')")        # 30: 13:30-14:00  back to back before (allowed)
acc "$CU" "$QA" >/dev/null
VB=$(acc "$CU" "$QB"); VC=$(acc "$CU" "$QC"); VD=$(acc "$CU" "$QD"); VE=$(acc "$CU" "$QE"); VF=$(acc "$CU" "$QF")
N16=$(db "select count(*) from lessons where coach_id = '$C' and status <> 'cancelled' and during && tstzrange($(at 15 '13:00'), $(at 15 '16:15'))")
ok "R16 different durations: the 90-min overlapping the start, the 30-min inside and the 90-min overlapping the end refused (lesson_overlap); back-to-back before and after accepted; 3 lessons, none overlapping" \
   "$(has "$VB" lesson_overlap && has "$VC" lesson_overlap && has "$VD" lesson_overlap && ! has "$VE" overlap && ! has "$VF" overlap && [ "$N16" = 3 ] && [ "$(lessons_overlapping)" = 0 ] && echo yes)" "$VB | $VC | $VD | $VE | $VF | $N16 | $(lessons_overlapping)"

# ---- R17: expired requests
Ea=$(pl ea); Eb=$(pl eb)
X1=$(req "$Ea" "$C" "$O" "$(at 16 '10:00')"); db "update lesson_requests set created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour' where id = '$X1'" >/dev/null
X2=$(req "$Eb" "$C" "$O" "$(at 16 '12:00')"); db "update lesson_requests set during = tstzrange(now() - interval '5 minutes', now() + interval '55 minutes'), expires_at = now() + interval '1 hour' where id = '$X2'" >/dev/null
A1=$(acc "$CU" "$X1"); A2=$(acc "$CU" "$X2")
X3=$(req "$Ea" "$C" "$O" "$(at 16 '14:00')"); db "update lesson_requests set expires_at = now() - interval '1 minute' where id = '$X3'" >/dev/null
W3=$(as "$Ea" "select withdraw_lesson_request('$X3')")
RD17="$(as "$Ea" "select string_agg(status, ',' order by starts_at) from my_lesson_requests() where id in ('$X1', '$X3')") $(as "$Eb" "select status from my_lesson_requests() where id = '$X2'")"
TICK=$(db "select expire_lesson_requests()"); ST17=$(db "select count(*) from lesson_requests where id in ('$X1', '$X2', '$X3') and status = 'expired'")
N17=$(db "select count(*) from lessons where coach_id = '$C' and during && tstzrange(now() - interval '1 hour', now() + interval '1 hour')")
ok "R17 expired 24 h after sending and at the lesson's start: accept refused (request_expired) both ways; withdraw of an expired request refused; all read 'expired', the tick writes them; no lesson" \
   "$(has "$A1" request_expired && has "$A2" request_expired && has "$W3" request_expired && [ "$RD17" = "expired,expired expired" ] && [ "$ST17" = 3 ] && [ "$N17" = 0 ] && echo yes)" "$A1 | $A2 | $W3 | $RD17 | $TICK/$ST17 | $N17"

# ---- R18: the coach's availability changed after the request (coach C5: weekly hours 08-22 every day)
Ga=$(pl ga); Gb=$(pl gb); Gc=$(pl gc)
Y1=$(req "$Ga" "$C5" "$O5" "$(at 17 '10:00')"); Y2=$(req "$Gb" "$C5" "$O5" "$(at 18 '19:00')")
as "$CU5" "select set_coach_day(current_date + 17, false, null, null)" >/dev/null                  # day off
B1=$(acc "$CU5" "$Y1")
as "$CU5" "select set_coach_hours('[{\"weekday\":0,\"start\":\"08:00\",\"end\":\"18:00\"},{\"weekday\":1,\"start\":\"08:00\",\"end\":\"18:00\"},{\"weekday\":2,\"start\":\"08:00\",\"end\":\"18:00\"},{\"weekday\":3,\"start\":\"08:00\",\"end\":\"18:00\"},{\"weekday\":4,\"start\":\"08:00\",\"end\":\"18:00\"},{\"weekday\":5,\"start\":\"08:00\",\"end\":\"18:00\"},{\"weekday\":6,\"start\":\"08:00\",\"end\":\"18:00\"}]'::jsonb)" >/dev/null
B2=$(acc "$CU5" "$Y2")
Y3=$(req "$Gc" "$C5" "$O5" "$(at 18 '20:00')")
as "$CU5" "select set_coach_day(current_date + 17, null, null, null)" >/dev/null                    # back to weekly hours
B3=$(acc "$CU5" "$Y1")
ok "R18 changed availability: a day off and shorter weekly hours refuse the accept (availability_changed); a request outside the new hours refused (coach_time_taken); restored hours accept" \
   "$(has "$B1" availability_changed && has "$B2" availability_changed && has "$Y3" coach_time_taken && echo "$B3" | grep -qE '^[0-9a-f-]{36}$' && [ "$(db "select status from lesson_requests where id = '$Y2'")" = pending ] && echo yes)" "$B1 | $B2 | $Y3 | $B3"

# ---- R19: unauthorized acceptance
Ua=$(pl ua); U1=$(req "$Ua" "$C2" "$O2" "$(at 19 '10:00')"); RU=$(rev "$U1")
ADM=$(mk admin1); db "update profiles set roles = '{player,admin}' where id = '$ADM'" >/dev/null
Z1=$(as "$CU" "select decide_lesson_request('$U1', true, null, $RU)")        # another coach
Z2=$(as "$Ua" "select decide_lesson_request('$U1', true, null, $RU)")        # the requesting player
Z3=$(as "$P3" "select decide_lesson_request('$U1', true, null, $RU)")        # an unrelated player
Z4=$(as "$ADM" "select decide_lesson_request('$U1', true, null, $RU)")       # an administrator who is not the coach
Z5=$($PSQL -X -At -q -d $T -c "set role anon" -c "select decide_lesson_request('$U1', true, null, $RU)" 2>&1 | tail -1)
db "update coaches set blocked_at = now(), block_reason = 'test' where id = '$C2'" >/dev/null; db "update lesson_requests set status = 'pending', decline_reason = null, decided_at = null where id = '$U1'" >/dev/null
Z6=$(as "$CU2" "select decide_lesson_request('$U1', true, null, $(rev "$U1"))")   # the coach, blocked meanwhile
N19=$(db "select count(*) from lessons where coach_id = '$C2'")
ok "R19 unauthorized acceptance refused: another coach (not_found), the player / another player / an admin (not_a_coach), anonymous (permission denied), a blocked coach (forbidden); no lesson" \
   "$(has "$Z1" not_found && has "$Z2" not_a_coach && has "$Z3" not_a_coach && has "$Z4" not_a_coach && has "$Z5" "permission denied" && has "$Z6" forbidden && [ "$N19" = 0 ] && echo yes)" "$Z1 | $Z2 | $Z3 | $Z4 | $Z5 | $Z6 | $N19"

# ---- races on sending: three sessions at once; the first holds its transaction 2 s so the others arrive while it is open
# the statement's own answer only: not the session's set_config echo (the caller's id) nor psql's follow-up notes
heldr() { held "$1" "$2" "$3" | grep -vxF -- "$1" | grep -v "current transaction is aborted"; }
race3() {  # $1 caller; then three statements; outputs /tmp/lreq.r1 .r2 .r3
  local p=$1; ( heldr "$p" "$2" 2 > /tmp/lreq.r1 ) & sleep 0.5
  ( heldr "$p" "$3" 0 > /tmp/lreq.r2 ) & ( heldr "$p" "$4" 0 > /tmp/lreq.r3 ) & wait; }
ids() { cat /tmp/lreq.r1 /tmp/lreq.r2 /tmp/lreq.r3 | grep -cE '^[0-9a-f-]{36}$'; }
refused() { cat /tmp/lreq.r1 /tmp/lreq.r2 /tmp/lreq.r3 | grep -c -- "$1"; }
outs() { cat /tmp/lreq.r1 /tmp/lreq.r2 /tmp/lreq.r3 | tr '\n' ' '; }
rq() { echo "select request_lesson('$1', '$2', $3, null, null, '$4')"; }
CX=(); OX=(); for k in 6 7 8 9 10 11 12; do u=$(mk "coach$k"); c=$(coach "$u"); CX+=("$c"); OX+=("$(offer "$c" individual 1)"); done
pending() { db "select count(*) from lesson_requests where player_id = '$1' and status = 'pending'"; }

# ---- R20 (CR-1)
P20=$(mk p20); TK=$(cat /proc/sys/kernel/random/uuid); Q="$(rq "${CX[0]}" "${OX[0]}" "$(at 21 '10:00')" "$TK")"
race3 "$P20" "$Q" "$Q" "$Q"
U20=$(cat /tmp/lreq.r1 /tmp/lreq.r2 /tmp/lreq.r3 | grep -E '^[0-9a-f-]{36}$' | sort -u | wc -l)
N20=$(db "select count(*) from lesson_requests where player_id = '$P20'"); T20=$(db "select count(*) from notifications where kind = 'lesson_request' and actor_id = '$P20'")
ok "R20 RACE one attempt three times at once: one request, every call answered with its id, one notice to the coach" \
   "$( [ "$(ids)" = 3 ] && [ "$U20" = 1 ] && [ "$N20" = 1 ] && [ "$T20" = 1 ] && echo yes)" "$(outs)| rows $N20 notices $T20"

# ---- R21
P21=$(mk p21); req "$P21" "${CX[0]}" "${OX[0]}" "$(at 21 '12:00')" >/dev/null; req "$P21" "${CX[1]}" "${OX[1]}" "$(at 21 '12:00')" >/dev/null
race3 "$P21" "$(rq "${CX[2]}" "${OX[2]}" "$(at 22 '10:00')" "$(cat /proc/sys/kernel/random/uuid)")" \
             "$(rq "${CX[3]}" "${OX[3]}" "$(at 22 '10:00')" "$(cat /proc/sys/kernel/random/uuid)")" \
             "$(rq "${CX[4]}" "${OX[4]}" "$(at 22 '10:00')" "$(cat /proc/sys/kernel/random/uuid)")"
ok "R21 RACE three sends at once with 2 pending: one created, two request_limit; 3 pending" \
   "$( [ "$(ids)" = 1 ] && [ "$(refused request_limit)" = 2 ] && [ "$(pending "$P21")" = 3 ] && echo yes)" "$(outs)| pending $(pending "$P21")"

# ---- R22
P22=$(mk p22); race3 "$P22" "$(rq "${CX[5]}" "${OX[5]}" "$(at 22 '12:00')" "$(cat /proc/sys/kernel/random/uuid)")" \
                            "$(rq "${CX[5]}" "${OX[5]}" "$(at 22 '14:00')" "$(cat /proc/sys/kernel/random/uuid)")" \
                            "$(rq "${CX[5]}" "${OX[5]}" "$(at 22 '16:00')" "$(cat /proc/sys/kernel/random/uuid)")"
ok "R22 RACE three sends at once to one coach: one pending, two request_limit_coach" \
   "$( [ "$(ids)" = 1 ] && [ "$(refused request_limit_coach)" = 2 ] && [ "$(pending "$P22")" = 1 ] && echo yes)" "$(outs)| pending $(pending "$P22")"

# ---- R23
P23=$(mk p23); for i in $(seq 1 9); do db "insert into lesson_requests (coach_id, player_id, offering_id, sport, minutes, price_usd, during, token, expires_at, status)
  values ('${CX[6]}', '$P23', '${OX[6]}', 'padel', 60, 25, tstzrange($(at 23 '08:00') + interval '$i hours', $(at 23 '09:00') + interval '$i hours'), gen_random_uuid(), now() + interval '1 day', 'withdrawn')" >/dev/null; done
race3 "$P23" "$(rq "${CX[0]}" "${OX[0]}" "$(at 24 '10:00')" "$(cat /proc/sys/kernel/random/uuid)")" \
             "$(rq "${CX[1]}" "${OX[1]}" "$(at 24 '10:00')" "$(cat /proc/sys/kernel/random/uuid)")" \
             "$(rq "${CX[2]}" "${OX[2]}" "$(at 24 '10:00')" "$(cat /proc/sys/kernel/random/uuid)")"
G23="$(ids)/$(refused slow_down)/$(outs)"
SENT23=$(db "select count(*) from lesson_requests where player_id = '$P23' and created_at > now() - interval '24 hours'")
P23b=$(mk p23b); for i in 1 2; do db "insert into lesson_requests (coach_id, player_id, offering_id, sport, minutes, price_usd, during, token, expires_at, status)
  values ('${CX[3]}', '$P23b', '${OX[3]}', 'padel', 60, 25, tstzrange($(at 23 '08:00') + interval '$i hours', $(at 23 '09:00') + interval '$i hours'), gen_random_uuid(), now() + interval '1 day', 'withdrawn')" >/dev/null; done
( heldr "$P23b" "$(rq "${CX[3]}" "${OX[3]}" "$(at 25 '10:00')" "$(cat /proc/sys/kernel/random/uuid)")" 2 > /tmp/lreq.r1 ) & sleep 0.5
( heldr "$P23b" "$(rq "${CX[3]}" "${OX[3]}" "$(at 25 '12:00')" "$(cat /proc/sys/kernel/random/uuid)")" 0 > /tmp/lreq.r2 ) & wait; : > /tmp/lreq.r3
TOC=$(db "select count(*) from lesson_requests where player_id = '$P23b' and coach_id = '${CX[3]}' and created_at > now() - interval '24 hours'")
ok "R23 RACE rolling limits: 9 sent + 3 at once -> one created, two slow_down (10 in 24 h); 2 to a coach + 2 at once -> one created, one refused (3 to that coach)" \
   "$( [ "${G23%%/*}" = 1 ] && [ "$(echo "$G23" | cut -d/ -f2)" = 2 ] && [ "$SENT23" = 10 ] && [ "$(ids)" = 1 ] && cat /tmp/lreq.r1 /tmp/lreq.r2 | grep -qE "slow_down|request_limit_coach" && [ "$TOC" = 3 ] && echo yes)" "$G23 | sent $SENT23 | $(outs) | to coach $TOC"

# ---- R24 repeated acceptance
P24=$(mk p24); Q24=$(req "$P24" "${CX[6]}" "${OX[6]}" "$(at 26 '10:00')"); RV24=$(rev "$Q24"); CU24=$(db "select profile_id from coaches where id = '${CX[6]}'")
A24="select decide_lesson_request('$Q24', true, null, $RV24)"
race3 "$CU24" "$A24" "$A24" "$A24"
A4=$(acc "$CU24" "$Q24")
NL24=$(db "select count(*) from lessons where coach_id = '${CX[6]}' and status <> 'cancelled'"); NP24=$(db "select count(*) from lesson_participants lp join lessons l on l.id = lp.lesson_id where l.coach_id = '${CX[6]}'")
NT24=$(db "select count(*) from notifications where profile_id = '$P24' and kind = 'lesson_update'")
BADW=$(cat /tmp/lreq.r1 /tmp/lreq.r2 /tmp/lreq.r3 | grep -vE '^[0-9a-f-]{36}$' | grep -cvE "request_not_pending|stale_request")
ok "R24 RACE repeated acceptance (3 at once, then a 4th): one lesson, one participant, one notice; the others refused request_not_pending/stale_request" \
   "$( [ "$(ids)" = 1 ] && [ "$BADW" = 0 ] && has "$A4" request_not_pending && [ "$NL24/$NP24/$NT24" = 1/1/1 ] && echo yes)" "$(outs)| 4th $A4 | $NL24/$NP24/$NT24"

# ==================================================================== CR-3
cuser() { db "select profile_id from coaches where id = '$1'"; }
# every line a call printed (a refusal raised inside a trigger carries several lines of context)
asx() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | tr '\n' ' '; }
occ() { db "select count(*) from lesson_participants where player_id = '$1'"; }
client() { db "insert into coach_clients (coach_id, profile_id, name) values ('$1', $( [ -n "$2" ] && echo "'$2'" || echo null ), '${3:-Client}') returning id"; }
DX=(); EX=(); for k in 13 14 15 16; do u=$(mk "coach$k"); c=$(coach "$u"); DX+=("$c"); EX+=("$(offer "$c" individual 1 60)"); done
# ---- R25 two coaches accept the same player at the same instant, 5 rounds
ok25=yes; detail25=""
for round in 1 2 3 4 5; do
  P=$(mk "p25r$round"); QA=$(req "$P" "${DX[0]}" "${EX[0]}" "$(at $((3 + round)) '10:00')"); QB=$(req "$P" "${DX[1]}" "${EX[1]}" "$(at $((3 + round)) '10:30')")
  UA=$(cuser "${DX[0]}"); UB=$(cuser "${DX[1]}"); RA=$(rev "$QA"); RB=$(rev "$QB")
  NB0=$(db "select count(*) from notifications where profile_id = '$P'")
  ( heldr "$UA" "select decide_lesson_request('$QA', true, null, $RA)" 2 > /tmp/lreq.r1 ) & sleep 0.5
  ( heldr "$UB" "select decide_lesson_request('$QB', true, null, $RB)" 0 > /tmp/lreq.r2 ) & wait; : > /tmp/lreq.r3
  N=$(db "select count(*) from lessons l join lesson_participants lp on lp.lesson_id = l.id join coach_clients c on c.id = lp.client_id where c.profile_id = '$P' and l.status <> 'cancelled'")
  LB=$(db "select count(*) from lessons where coach_id = '${DX[1]}' and during && tstzrange($(at $((3 + round)) '10:30'), $(at $((3 + round)) '11:30'))")
  CB=$(db "select count(*) from coach_clients where coach_id = '${DX[1]}' and profile_id = '$P'")
  SB=$(db "select status || '/' || rev from lesson_requests where id = '$QB'")
  NB=$(db "select count(*) from notifications where profile_id = '$P'")
  if ! { [ "$N" = 1 ] && [ "$(occ "$P")" = 1 ] && grep -q client_time_taken /tmp/lreq.r2 && [ "$LB" = 0 ] && [ "$CB" = 0 ] && [ "$SB" = "pending/$RB" ] && [ $((NB - NB0)) = 1 ]; }; then
    ok25=no; detail25="round $round: lessons $N occ $(occ "$P") | $(tr '\n' ' ' < /tmp/lreq.r1) | $(tr '\n' ' ' < /tmp/lreq.r2) | B lesson $LB client $CB request $SB notices +$((NB - NB0))"; break; fi
  db "update lessons set status = 'cancelled' where coach_id in ('${DX[0]}', '${DX[1]}')" >/dev/null
done
ok "R25 RACE two coaches accept one player's overlapping requests at the same instant (5 rounds): one lesson; the other refused client_time_taken, nothing of it written" "$ok25" "$detail25"

# ---- R26 overlap shapes, back-to-back, cancel frees, early refusal on request
P26=$(mk p26); C26=$(client "${DX[0]}" "$P26"); U0=$(cuser "${DX[0]}"); U1=$(cuser "${DX[1]}")
L26=$(as "$U0" "select create_lesson('individual', 'padel', $(at 12 '12:00'), 60, 1, null, null, null, array['$C26']::uuid[], 20)")
C26b=$(client "${DX[1]}" "$P26")
shape() { as "$U1" "select create_lesson('individual', 'padel', $(at 12 "$1"), $2, 1, null, null, null, array['$C26b']::uuid[], 20)"; }
S1=$(shape '11:30' 60); S2=$(shape '12:15' 30); S3=$(shape '11:00' 180); S4=$(shape '12:00' 60); S5=$(shape '12:30' 60)
B1=$(shape '11:00' 60); B2=$(shape '13:00' 60)
REQ26=$(req "$P26" "${DX[2]}" "${EX[2]}" "$(at 12 '12:30')")
REQok=$(req "$P26" "${DX[3]}" "${EX[3]}" "$(at 12 '15:00')")
as "$U0" "select cancel_lesson('$L26', (select rev from lessons where id = '$L26'), null)" >/dev/null
AFTER=$(shape '12:00' 60)
ok "R26 partial, inner, outer, identical and end overlaps refused (client_time_taken); back-to-back allowed; request for an occupied time refused (player_time_taken), another time allowed; cancelling frees the time" \
   "$(has "$S1" client_time_taken && has "$S2" client_time_taken && has "$S3" client_time_taken && has "$S4" client_time_taken && has "$S5" client_time_taken \
      && echo "$B1$B2" | grep -qE '^[0-9a-f-]{36}[0-9a-f-]{36}$' && has "$REQ26" player_time_taken && echo "$REQok" | grep -qE '^[0-9a-f-]{36}$' && echo "$AFTER" | grep -qE '^[0-9a-f-]{36}$' && echo yes)" \
   "$S1|$S2|$S3|$S4|$S5|$B1|$B2|$REQ26|$REQok|$AFTER"

# ---- R27 every path
P27=$(mk p27); K0=$(client "${DX[0]}" "$P27"); K1=$(client "${DX[1]}" "$P27")
L0=$(as "$U0" "select create_lesson('individual', 'padel', $(at 14 '10:00'), 60, 1, null, null, null, array['$K0']::uuid[], 20)")
NL0=$(db "select count(*) from lessons where coach_id = '${DX[1]}'")
E1=$(as "$U1" "select create_lesson('group', 'padel', $(at 14 '10:30'), 60, 4, null, null, null, array['$K1']::uuid[], 20)")
NL1=$(db "select count(*) from lessons where coach_id = '${DX[1]}'")
G=$(as "$U1" "select create_lesson('group', 'padel', $(at 14 '10:30'), 60, 4, null, null, null, array[]::uuid[], 20)")
E2=$(asx "$U1" "select add_lesson_participant('$G', '$K1', 20)")
G2=$(as "$U1" "select create_lesson('group', 'padel', $(at 14 '15:00'), 60, 4, null, null, null, array['$K1']::uuid[], 20)")
E3=$(asx "$U1" "select update_lesson('$G2', (select rev from lessons where id = '$G2'), $(at 14 '09:30'), 60, 4, null, null, null, null)")
STILL=$(db "select to_char(lower(during) at time zone 'Asia/Beirut', 'HH24:MI') from lessons where id = '$G2'")
G3=$(as "$U1" "select create_lesson('individual', 'padel', $(at 15 '10:00'), 60, 1, null, null, null, array['$K1']::uuid[], 20)")
as "$U1" "select cancel_lesson('$G3', (select rev from lessons where id = '$G3'), null)" >/dev/null
as "$U0" "select create_lesson('individual', 'padel', $(at 15 '10:00'), 60, 1, null, null, null, array['$K0']::uuid[], 20)" >/dev/null
E4=$(db "update lessons set status = 'scheduled' where id = '$G3'" 2>&1)
P27b=$(mk p27b); KU=$(client "${DX[2]}" ""); U2=$(cuser "${DX[2]}")
KL=$(client "${DX[0]}" "$P27b")
as "$U0" "select create_lesson('individual', 'padel', $(at 16 '10:00'), 60, 1, null, null, null, array['$KL']::uuid[], 20)" >/dev/null
as "$U2" "select create_lesson('individual', 'padel', $(at 16 '10:30'), 60, 1, null, null, null, array['$KU']::uuid[], 20)" >/dev/null
CODE=$(as "$U2" "select coach_client_link_code('$KU')")
E5=$(asx "$P27b" "select accept_coach_client_link('$CODE')")
UNL=$(db "select profile_id is null from coach_clients where id = '$KU'")
E6=$(db "alter table lesson_participants disable trigger lesson_participants_occupancy;
         insert into lesson_participants (lesson_id, client_id, price_usd, player_id, player_during)
           select l.id, '$K1', 1, '$P27', l.during from lessons l where l.id = '$G';" 2>&1; db "alter table lesson_participants enable trigger lesson_participants_occupancy" >/dev/null)
ok "R27 every path: create_lesson refused and rolled back; add_lesson_participant, a move onto the player's other lesson, restoring a cancelled lesson refused; linking refused (link_time_taken) and left unlinked; a write with the trigger off refused by the constraint" \
   "$(has "$E1" client_time_taken && [ "$NL0" = "$NL1" ] && has "$E2" client_time_taken && has "$E3" client_time_taken && [ "$STILL" = "15:00" ] && has "$E4" client_time_taken \
      && has "$E5" link_time_taken && [ "$UNL" = t ] && has "$E6" lesson_participants_player_no_overlap && echo yes)" "$E1 | $NL0/$NL1 | $E2 | $E3 | $STILL | $E4 | $E5 | $UNL | $E6"

# ---- R28 lock order under races
QA28=(); QB28=(); for i in 1 2; do QA28+=("$(mk "p28_$i")"); done
KA=(); KB=(); for pl in "${QA28[@]}"; do KA+=("$(client "${DX[2]}" "$pl")"); KB+=("$(client "${DX[3]}" "$pl")"); done
U3=$(cuser "${DX[3]}"); dl=0; part=0
for round in $(seq 1 15); do
  d=$((17 + round % 9)); h=$(printf '%02d' $((8 + round % 12)))
  A="select create_lesson('group', 'padel', $(at $d "$h:00"), 60, 4, null, null, null, array['${KA[0]}', '${KA[1]}']::uuid[], 20)"
  B="select create_lesson('group', 'padel', $(at $d "$h:00"), 60, 4, null, null, null, array['${KB[1]}', '${KB[0]}']::uuid[], 20)"
  ( heldr "$U2" "$A" 0 > /tmp/lreq.r1 ) & ( heldr "$U3" "$B" 0 > /tmp/lreq.r2 ) & wait
  grep -q "deadlock" /tmp/lreq.r1 /tmp/lreq.r2 && dl=$((dl+1))
  n=$(cat /tmp/lreq.r1 /tmp/lreq.r2 | grep -cE '^[0-9a-f-]{36}$'); [ "$n" = 1 ] || part=$((part+1))
done
GA=$(as "$U2" "select create_lesson('group', 'padel', $(at 27 '08:00'), 60, 4, null, null, null, array['${KA[0]}', '${KA[1]}']::uuid[], 20)")
GB=$(as "$U3" "select create_lesson('group', 'padel', $(at 27 '10:00'), 60, 4, null, null, null, array['${KB[1]}', '${KB[0]}']::uuid[], 20)")
mdl=0; for round in $(seq 1 15); do
  ( heldr "$U2" "select update_lesson('$GA', (select rev from lessons where id = '$GA'), $(at 27 '08:00') + interval '$round minutes', 60, 4, null, null, null, null)" 0 > /tmp/lreq.r1 ) &
  ( heldr "$U3" "select update_lesson('$GB', (select rev from lessons where id = '$GB'), $(at 27 '10:00') + interval '$round minutes', 60, 4, null, null, null, null)" 0 > /tmp/lreq.r2 ) & wait
  grep -q "deadlock" /tmp/lreq.r1 /tmp/lreq.r2 && mdl=$((mdl+1))
done
ok "R28 RACE lock order: 15 simultaneous coach-made group lessons with shared players in opposite orders and 15 simultaneous group moves: 0 deadlocks; each create pair gives exactly one lesson (the other client_time_taken)" \
   "$( [ "$dl" = 0 ] && [ "$part" = 0 ] && [ "$mdl" = 0 ] && [ "$(lessons_overlapping)" = 0 ] && echo yes)" "create deadlocks $dl, rounds without exactly one lesson $part, move deadlocks $mdl"

# ---- R29 not forgeable
P29=$(mk p29); K29=$(client "${DX[3]}" "$P29")
L29=$(as "$U3" "select create_lesson('individual', 'padel', $(at 26 '18:00'), 60, 1, null, null, null, array['$K29']::uuid[], 20)")
db "update lesson_participants set player_id = gen_random_uuid(), player_during = tstzrange(now(), now() + interval '1 minute') where lesson_id = '$L29'" >/dev/null
F=$(db "select (player_id = '$P29') || '/' || (player_during = (select during from lessons where id = '$L29')) from lesson_participants where lesson_id = '$L29'")
DIRECT=$(as "$P29" "update lesson_participants set player_id = null where lesson_id = '$L29'")
ok "R29 the occupancy columns always follow the client and the lesson (a write of other values is replaced); players and coaches cannot write participants directly" \
   "$( [ "$F" = "true/true" ] && has "$DIRECT" "permission denied" && echo yes)" "$F | $DIRECT"

# ---- R30 deletion leaves no orphan
P30=$(mk p30); K30a=$(client "${DX[2]}" "$P30"); K30b=$(client "${DX[3]}" "$P30")
L30a=$(as "$U2" "select create_lesson('individual', 'padel', $(at 25 '18:00'), 60, 1, null, null, null, array['$K30a']::uuid[], 20)")
R30=$(req "$P30" "${DX[0]}" "${EX[0]}" "$(at 25 '20:00')")
Q30=$(mk q30); L30q=$(as "$U3" "select create_lesson('individual', 'padel', $(at 25 '18:00'), 60, 1, null, null, null, array['$(client "${DX[3]}" "$Q30")']::uuid[], 20)")
RQ=$(req "$Q30" "${DX[1]}" "${EX[1]}" "$(at 25 '21:00')")
BEFORE=$(occ "$Q30")
DEL=$(db "delete from auth.users where id = '$P30'" 2>&1)
OR1=$(db "select count(*) from lesson_participants where player_id = '$P30'")
OR2=$(db "select count(*) from lesson_requests where player_id = '$P30'")
OR3=$(db "select count(*) from lesson_participants lp join coach_clients c on c.id = lp.client_id where lp.player_id is not null and c.profile_id is distinct from lp.player_id")
CU30=$(cuser "${DX[1]}"); DEL2=$(db "delete from auth.users where id = '$CU30'" 2>&1)
OR4=$(db "select count(*) from lesson_requests where coach_id = '${DX[1]}'")
ok "R30 account deletion: the player's occupancy cleared, their requests gone; a deleted coach's requests gone; another player's occupancy kept; no participant row points at a player its client no longer is" \
   "$( [ "$OR1/$OR2/$OR3/$OR4" = "0/0/0/0" ] && [ "$(occ "$Q30")" = "$BEFORE" ] && [ "$BEFORE" = 1 ] && echo yes)" "$DEL | $OR1/$OR2/$OR3/$OR4 | occ $BEFORE -> $(occ "$Q30") | $DEL2"

echo "lesson requests (development): $pass passed, $fail failed"
[ "$fail" = 0 ]
