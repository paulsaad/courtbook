#!/usr/bin/env bash
# Stage s16 (0170, Main 26 Dec; expanded overnight 26-27 Dec per Paul's M2/M3): account deletion for accounts with
# coaching activity, by the immediate route (close_my_account) and the 24-hour request (request_account_deletion, also
# the Apple Hide My Email fallback). Checks the actual clean-up (places removed, lessons cancelled, notices written, past
# lessons untouched), not only the answer; that the closed-account lockout still refuses everything else; and that the
# clean-up mark cannot be used by anyone else or outlive its transaction.
#
# Which scenarios were defective before 0170 (CONTROL=no0170 asserts each of these fails, nothing recorded):
#   a participant in an upcoming lesson (either route): coaching_withdraw notifies the coach -> refused by the lockout;
#   a coach with ANY upcoming lesson (either route), even an empty one: cancelling it runs lesson_notify's insert into
#   notifications, and the lockout is a STATEMENT trigger, so the insert is refused even when it would add no row.
# Not defective (pass with or without 0170, kept as regression): open lesson requests either way (lesson_requests_close
# writes no notice and lesson_requests is not under the lockout), a coach with only past lessons, a coach's client
# with no lesson, an account with no coaching at all.
#
#   D1 participant, immediate          D2 participant, 24-hour          D3 coach, 2 lessons x different participants, immediate
#   D4 coach, 24-hour                  D5 player-and-coach, immediate   D6 coach with an empty upcoming lesson only
#   D6b coach with only a past lesson  D6c a coach's client with no lesson
#   D7 two open requests as player + two incoming as coach            D8 no lessons (both routes)
#   D9 repeated: a second 24-hour request and a second immediate close change nothing
#   D10 failure then retry: a failing clean-up leaves NOTHING behind (no deletion row, places/lessons as before); retry works
#   D11 in ONE transaction: after the request, a further write by the same account is refused (mark already cleared)
#   D12 the mark is transaction-local: gone in the next transaction on the same connection; a locked account cannot use a
#       mark naming another account; client-callable functions never call set_config with a caller-chosen name
#   D13 a past lesson and its participants stay as they were (history)
#   R1/R2 concurrent: the coach cancels the lesson while the participant asks for the 24-hour deletion, both orders:
#       the second waits; request first -> the cancel is refused as stale (lesson changed), cancel first -> both succeed
#   D0 the lockout still refuses the locked account's ordinary writes afterwards
# Scratch copy of club090 + 0154..0169 (+ 0170). LOCAL / CI.  PG_MODULE=<dir with pg> for R1/R2 (lockstep.mjs).
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/closing_cleanup.sh            (CONTROL=no0170 for the controls)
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
st() { db "select coalesce(string_agg(status, ','), 'none') from account_deletions where subject_id = '$1'"; }
place() { db "select status from lesson_participants where lesson_id = '$1' and client_id = '$2'"; }
lst() { db "select status from lessons where id = '$1'"; }
nn() { db "select count(*) from notifications where profile_id = '$1' and lesson_id = '$2'"; }
client() { db "insert into coach_clients (coach_id, profile_id, name) values ('$1', '$2', '$3') returning id"; }
lesson() { as "$1" "select create_lesson('group', 'padel', $(at "$2" "$3"), 60, 6, '$K1', null, null, array[$4]::uuid[], 20, null)"; }
approve() { db "insert into coach_clubs (coach_id, club_id, status) values ('$1', '$K1', 'approved')" >/dev/null; }
isid() { echo "$1" | grep -qE '^[0-9a-f-]{36}$'; }
DEF=$([ "$CONTROL" = no0170 ] && echo control || echo fix)
defect() {  # name, ok-under-fix (yes/..), detail: the case 0170 fixes; under the control it must show the defect
  if [ $DEF = control ]; then ok "$1: CONTROL no0170 -> the defect shows (refused, nothing recorded)" "$( [ "$2" != yes ] && echo yes)" "$3"; else ok "$1" "$2" "$3"; fi; }

# D1 participant, immediate
read -r CU1 C1 <<<"$(newcoach d1coach)"; approve "$C1"; P=$(mk d1p); Q=$(mk d1q)
A=$(client "$C1" "$P" d1p); B=$(client "$C1" "$Q" d1q); G=$(lesson "$CU1" 5 '10:00' "'$A', '$B'"); isid "$G" || { echo "fixture D1: $G"; exit 2; }
n0=$(nn "$CU1" "$G"); R=$(as "$P" "select close_my_account('web')")
defect "D1 participant, immediate: 'closing'; their place removed; the other participant stays; the coach is told" \
  "$( [ "$(st "$P")" = closing ] && [ "$(place "$G" "$A")" = removed ] && [ "$(place "$G" "$B")" = in ] && [ "$(nn "$CU1" "$G")" -gt "$n0" ] && echo yes)" "$R | $(st "$P") | $(place "$G" "$A")/$(place "$G" "$B")"

# D2 participant, 24-hour
P=$(mk d2p); A=$(client "$C1" "$P" d2p); G2=$(lesson "$CU1" 6 '10:00' "'$A'"); isid "$G2" || { echo "fixture D2: $G2"; exit 2; }
n0=$(nn "$CU1" "$G2"); R=$(as "$P" "select request_account_deletion('web')")
defect "D2 participant, 24-hour: 'requested'; their place removed; the coach is told" \
  "$( [ "$(st "$P")" = requested ] && [ "$(place "$G2" "$A")" = removed ] && [ "$(nn "$CU1" "$G2")" -gt "$n0" ] && echo yes)" "$R | $(st "$P") | $(place "$G2" "$A")"
D0P=$P

# D3 coach, two upcoming lessons with different participants, immediate (+ D13 a past lesson)
read -r CU3 C3 <<<"$(newcoach d3coach)"; approve "$C3"; X=$(mk d3x); Y=$(mk d3y); Z=$(mk d3z)
AX=$(client "$C3" "$X" d3x); AY=$(client "$C3" "$Y" d3y); AZ=$(client "$C3" "$Z" d3z)
L1=$(lesson "$CU3" 7 '09:00' "'$AX'"); L2=$(lesson "$CU3" 8 '09:00' "'$AY', '$AZ'"); isid "$L1" && isid "$L2" || { echo "fixture D3: $L1 $L2"; exit 2; }
PAST=$(db "insert into lessons (coach_id, kind, sport, during, capacity, place_club_id, status, source) values ('$C3', 'group', 'padel', tstzrange(now() - interval '3 days', now() - interval '3 days' + interval '1 hour'), 6, '$K1', 'scheduled', 'coach') returning id")
db "insert into lesson_participants (lesson_id, client_id, status, price_usd) values ('$PAST', '$AX', 'in', 20)" >/dev/null 2>&1
H0=$(db "select md5(string_agg(lp::text, '|' order by lp.client_id)) || md5((select l::text from lessons l where l.id = '$PAST')) from lesson_participants lp where lp.lesson_id = '$PAST'")
nx=$(nn "$X" "$L1"); ny=$(nn "$Y" "$L2"); nz=$(nn "$Z" "$L2")
R=$(as "$CU3" "select close_my_account('web')")
defect "D3 coach, 2 lessons, immediate: 'closing'; both lessons cancelled; each participant told" \
  "$( [ "$(st "$CU3")" = closing ] && [ "$(lst "$L1")" = cancelled ] && [ "$(lst "$L2")" = cancelled ] && [ "$(nn "$X" "$L1")" -gt "$nx" ] && [ "$(nn "$Y" "$L2")" -gt "$ny" ] && [ "$(nn "$Z" "$L2")" -gt "$nz" ] && echo yes)" "$R | $(st "$CU3") | $(lst "$L1")/$(lst "$L2")"
H1=$(db "select md5(string_agg(lp::text, '|' order by lp.client_id)) || md5((select l::text from lessons l where l.id = '$PAST')) from lesson_participants lp where lp.lesson_id = '$PAST'")
[ $DEF = fix ] && ok "D13 the coach's past lesson and its participant are unchanged (history)" "$( [ -n "$H0" ] && [ "$H0" = "$H1" ] && echo yes)" "$H0 / $H1"

# D4 coach, 24-hour
read -r CU4 C4 <<<"$(newcoach d4coach)"; approve "$C4"; X=$(mk d4x); AX=$(client "$C4" "$X" d4x); L4=$(lesson "$CU4" 9 '09:00' "'$AX'"); isid "$L4" || { echo "fixture D4: $L4"; exit 2; }
nx=$(nn "$X" "$L4"); R=$(as "$CU4" "select request_account_deletion('web')")
defect "D4 coach, 24-hour: 'requested'; the lesson cancelled; the participant told" \
  "$( [ "$(st "$CU4")" = requested ] && [ "$(lst "$L4")" = cancelled ] && [ "$(nn "$X" "$L4")" -gt "$nx" ] && echo yes)" "$R | $(st "$CU4") | $(lst "$L4")"

# D5 an account that is both a coach and a participant in another coach's lesson, immediate
read -r CU5 C5 <<<"$(newcoach d5both)"; approve "$C5"; X=$(mk d5x); AX=$(client "$C5" "$X" d5x); L5=$(lesson "$CU5" 10 '09:00' "'$AX'")
AS=$(client "$C1" "$CU5" d5both); L5b=$(lesson "$CU1" 10 '12:00' "'$AS'"); isid "$L5" && isid "$L5b" || { echo "fixture D5: $L5 $L5b"; exit 2; }
nx=$(nn "$X" "$L5"); nc=$(nn "$CU1" "$L5b"); R=$(as "$CU5" "select close_my_account('web')")
defect "D5 player-and-coach, immediate: own lesson cancelled (participant told); removed from the other lesson (that coach told)" \
  "$( [ "$(st "$CU5")" = closing ] && [ "$(lst "$L5")" = cancelled ] && [ "$(nn "$X" "$L5")" -gt "$nx" ] && [ "$(place "$L5b" "$AS")" = removed ] && [ "$(nn "$CU1" "$L5b")" -gt "$nc" ] && echo yes)" "$R | $(st "$CU5") | $(lst "$L5") | $(place "$L5b" "$AS")"

# D6 coach whose only upcoming lesson is empty: DEFECTIVE too (the lockout is a statement trigger: lesson_notify's insert
# is refused even when it would add no row)
read -r CU6 C6 <<<"$(newcoach d6coach)"; approve "$C6"; L6=$(lesson "$CU6" 11 '09:00' ""); isid "$L6" || { echo "fixture D6: $L6"; exit 2; }
R=$(as "$CU6" "select close_my_account('web')")
defect "D6 coach with only an empty upcoming lesson: 'closing'; the lesson cancelled" "$( [ "$(st "$CU6")" = closing ] && [ "$(lst "$L6")" = cancelled ] && echo yes)" "$R | $(st "$CU6") | $(lst "$L6")"
# D6b a coach with no upcoming lesson (one past lesson) and D6c a coach's client with no lesson: not defective
read -r CU6b C6b <<<"$(newcoach d6bcoach)"; approve "$C6b"
db "insert into lessons (coach_id, kind, sport, during, capacity, place_club_id, status, source) values ('$C6b', 'group', 'padel', tstzrange(now() - interval '2 days', now() - interval '2 days' + interval '1 hour'), 6, '$K1', 'scheduled', 'coach')" >/dev/null
P6c=$(mk d6c); client "$C6b" "$P6c" d6c >/dev/null
R1=$(as "$CU6b" "select close_my_account('web')"); R2=$(as "$P6c" "select request_account_deletion('web')")
ok "D6b/c coach with only a past lesson, and a coach's client with no lesson: both recorded (works with or without 0170)" "$( [ "$(st "$CU6b")" = closing ] && [ "$(st "$P6c")" = requested ] && echo yes)" "$R1 | $R2"

# D7 two open requests as player, two incoming as coach: not defective
read -r CU7 C7 <<<"$(newcoach d7coach)"; approve "$C7"; read -r CU7b C7b <<<"$(newcoach d7coachb)"; approve "$C7b"
O7=$(db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$C7', 'individual', 'padel', 60, 25, 1, true) returning id")
O7b=$(db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$C7b', 'individual', 'padel', 60, 25, 1, true) returning id")
P7=$(mk d7p); Q7=$(mk d7q); Q8=$(mk d7r)
as "$P7" "select request_lesson('$C7', '$O7', $(at 12 '09:00'), '$K1', null, gen_random_uuid())" >/dev/null
as "$P7" "select request_lesson('$C7b', '$O7b', $(at 12 '11:00'), '$K1', null, gen_random_uuid())" >/dev/null
as "$Q7" "select request_lesson('$C7b', '$O7b', $(at 13 '09:00'), '$K1', null, gen_random_uuid())" >/dev/null
as "$Q8" "select request_lesson('$C7b', '$O7b', $(at 13 '11:00'), '$K1', null, gen_random_uuid())" >/dev/null
pend() { db "select count(*) from lesson_requests where $1 and status = 'pending'"; }
b1=$(pend "player_id = '$P7'"); b2=$(pend "coach_id = '$C7b' and player_id <> '$P7'")
R1=$(as "$P7" "select request_account_deletion('web')"); R2=$(as "$CU7b" "select request_account_deletion('web')")
ok "D7 two open requests as player (withdrawn) and two incoming as coach (declined) (works with or without 0170)" \
  "$( [ "$b1" = 2 ] && [ "$b2" = 2 ] && [ "$(pend "player_id = '$P7'")" = 0 ] && [ "$(pend "coach_id = '$C7b'")" = 0 ] && [ "$(st "$P7")" = requested ] && [ "$(st "$CU7b")" = requested ] && echo yes)" "$b1/$b2 -> $(pend "player_id = '$P7'")/$(pend "coach_id = '$C7b'") | $R1 | $R2"

# D8 no lessons, both routes
P8=$(mk d8p); P8b=$(mk d8q); R1=$(as "$P8" "select close_my_account('web')"); R2=$(as "$P8b" "select request_account_deletion('web')")
ok "D8 no lessons: immediate 'closing', 24-hour 'requested'" "$( [ "$(st "$P8")" = closing ] && [ "$(st "$P8b")" = requested ] && echo yes)" "$R1 | $R2"

if [ $DEF = fix ]; then
  # D9 repeated
  T1=$(db "select requested_at from account_deletions where subject_id = '$D0P'"); R=$(as "$D0P" "select request_account_deletion('web')"); T2=$(db "select requested_at from account_deletions where subject_id = '$D0P'")
  R2=$(as "$P8" "select close_my_account('web')")
  ok "D9 repeated: a second 24-hour request keeps the same request; a second immediate close changes nothing" \
    "$( [ "$T1" = "$T2" ] && [ "$(st "$D0P")" = requested ] && [ "$(st "$P8")" = closing ] && [ "$(db "select count(*) from account_deletions where subject_id in ('$D0P', '$P8')")" = 2 ] && echo yes)" "$R | $R2 | $T1/$T2"

  # D10 failure then retry: a clean-up notice that fails (injected) rolls everything back; retry after the fault works
  read -r CUf Cf <<<"$(newcoach d10coach)"; approve "$Cf"; Pf=$(mk d10failme); Af=$(client "$Cf" "$Pf" d10failme); Lf=$(lesson "$CUf" 14 '09:00' "'$Af'")
  db "create function test_fail_notice() returns trigger language plpgsql as \$\$ begin if new.profile_id = '$CUf' then raise exception 'injected_failure'; end if; return new; end \$\$" >/dev/null
  db "create trigger test_fail_notice before insert on notifications for each row execute function test_fail_notice()" >/dev/null
  RF=$(as "$Pf" "select request_account_deletion('web')")
  F1="$(st "$Pf")|$(place "$Lf" "$Af")|$(lst "$Lf")"
  db "drop trigger test_fail_notice on notifications; drop function test_fail_notice()" >/dev/null
  RR=$(as "$Pf" "select request_account_deletion('web')")
  ok "D10 a failing clean-up leaves nothing behind (no deletion, place and lesson as before); the retry then works" \
    "$( echo "$RF" | grep -q injected_failure && [ "$F1" = "none|in|scheduled" ] && [ "$(st "$Pf")" = requested ] && [ "$(place "$Lf" "$Af")" = removed ] && echo yes)" "$RF | $F1 | $RR | $(st "$Pf")/$(place "$Lf" "$Af")"

  # D11 one transaction: request, then another write by the same account -> refused; nothing kept (whole tx rolls back)
  P11=$(mk d11p); K11=$K1
  OUT=$($PSQL -X -At -q -d $T -c "set role authenticated" -c "$(claims "$P11")" -c "begin" -c "select request_account_deletion('web') is not null" -c "select current_setting('matchslot.closing_cleanup', true) = ''" -c "select set_club_favourite('$K11', true)" -c "commit" 2>&1 | grep -vE '^(CONTEXT|PL/pgSQL|SQL statement|LINE)' | tr '\n' ' ')
  ok "D11 in one transaction: the mark is already cleared after the request, and the next write by that account is refused" \
    "$(echo "$OUT" | grep -q 'account_closed' && echo "$OUT" | grep -qE ' t t ERROR: +account_closed' && echo yes)" "$OUT"

  # D12 mark: transaction-local; useless for anyone but the account it names; not settable through client functions
  P12=$(mk d12p); as "$P12" "select request_account_deletion('web')" >/dev/null; P12o=$(mk d12other)
  NEXT=$($PSQL -X -At -q -d $T -c "begin" -c "select set_config('matchslot.closing_cleanup', 'x', true)" -c "commit" -c "select coalesce(current_setting('matchslot.closing_cleanup', true), '<null>')" 2>&1 | tail -1)
  OTHER=$($PSQL -X -At -q -d $T -c "set role authenticated" -c "$(claims "$P12")" -c "begin" -c "select set_config('matchslot.closing_cleanup', '$P12o', true) is not null" -c "select set_club_favourite('$K1', true)" -c "rollback" 2>&1 | grep -c account_closed)
  SETC=$(db "select coalesce(string_agg(p.oid::regprocedure::text, ', '), 'none') from pg_proc p where p.pronamespace = 'public'::regnamespace and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) and p.prosrc ~* 'set_config' and p.prosrc ~* 'matchslot\\.'")
  SETD=$(db "select coalesce(string_agg(p.oid::regprocedure::text, ', '), 'none') from pg_proc p where p.pronamespace = 'public'::regnamespace and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) and p.prosrc ~* 'set_config\\s*\\(\\s*(p_|\\$[0-9])'")
  ok "D12 the mark is gone in the next transaction; a mark naming another account does not unlock this one; no client function sets it or sets a caller-chosen setting" \
    "$( [ "$NEXT" = "" ] && [ "$OTHER" -ge 1 ] && [ "$SETC" = none ] && [ "$SETD" = none ] && echo yes)" "next=[$NEXT] other=$OTHER client-mark=$SETC caller-chosen=$SETD"

  # R1/R2 concurrent: coach cancels while the participant asks for the 24-hour deletion, both orders
  if [ -n "${PG_MODULE:-}" ]; then
    LS() { sudo -u postgres env PG_MODULE="$PG_MODULE" node supabase/tests/lib/lockstep.mjs "$T" "$1" "$2" "$3" "$4"; }
    read -r CUr Cr <<<"$(newcoach rcoach)"; approve "$Cr"
    for order in request cancel; do
      Pr=$(mk "r$order"); Ar=$(client "$Cr" "$Pr" "r$order"); Lr=$(lesson "$CUr" 15 "$( [ $order = request ] && echo 09:00 || echo 12:00)" "'$Ar'")
      RQ="select request_account_deletion('web')::text"; CN="select cancel_lesson('$Lr', (select rev from lessons where id = '$Lr'), 'race')::text"
      if [ $order = request ]; then J=$(LS "$Pr" "$RQ" "$CUr" "$CN"); else J=$(LS "$CUr" "$CN" "$Pr" "$RQ"); fi
      W=$(echo "$J" | jq -r .waited); A=$(echo "$J" | jq -r .a.ok); B=$(echo "$J" | jq -r '.b.error // "ok"')
      if [ $order = request ]; then  # the coach's cancel was written against the old version: refused as stale, lesson kept, place gone
        ok "R-request first: the coach's cancel waits, then is refused as stale (the lesson changed); 'requested'; place removed; no deadlock" \
          "$( [ "$W" = true ] && [ "$A" = true ] && [ "$B" = stale_lesson ] && [ "$(lst "$Lr")" = scheduled ] && [ "$(place "$Lr" "$Ar")" = removed ] && [ "$(st "$Pr")" = requested ] && echo yes)" "$J | $(lst "$Lr") | $(place "$Lr" "$Ar") | $(st "$Pr")"
      else
        ok "R-cancel first: the deletion request waits, then succeeds; lesson cancelled; 'requested'; no deadlock" \
          "$( [ "$W" = true ] && [ "$A" = true ] && [ "$B" = ok ] && [ "$(lst "$Lr")" = cancelled ] && [ "$(st "$Pr")" = requested ] && echo yes)" "$J | $(lst "$Lr") | $(st "$Pr")"
      fi
    done
  elif [ -n "${REQUIRE_RACE:-}" ]; then ok "R races required but PG_MODULE is not set" no "PG_MODULE unset"
  else echo "info R1/R2 skipped (PG_MODULE not set)"; fi

  # D0 lockout still holds for ordinary writes afterwards
  W=$(as "$D0P" "select set_club_favourite('$K1', true)::text")
  ok "D0 afterwards the locked account's ordinary writes are refused" "$(echo "$W" | grep -q account_closed && echo yes)" "$W"
fi
echo "closing clean-up (0170)${CONTROL:+ CONTROL=$CONTROL}: $pass passed, $fail failed"
[ $fail = 0 ]
