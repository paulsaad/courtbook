#!/usr/bin/env bash
# WS14 (24 Dec): lesson requests and lessons under real concurrency, on a copy of club090 (s9) with s10-s14 (0154-0165).
# Each race holds one side's transaction open for 2 s while the other side starts; the database's answer decides.
# Booking races (same slot, staff vs player, repeats, cancel vs reserve, refunds) are covered by supabase/tests/races/*
# and are not repeated here. LOCAL ONLY.
# Already covered, NOT repeated here: supabase/tests/coaching/lesson_requests.sh R9 (two accepts, same time), R10
# (withdraw vs accept), R18 (availability changed), R24 (repeated acceptance), R25 (two coaches, one player), each with a
# CONTROL that removes the protection. The one case those leave out:
#   X1 an acceptance and the coach's OWN new lesson at the same time, at once (both orders): one lesson
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/lesson_races101.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lraces101; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lr101.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lr101.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
clean() { sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement|BEGIN|COMMIT|ROLLBACK)$|^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]|^$' | tail -1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | clean; }
# as(), inside a transaction held open 2 s after the call (the "slow" side of a race); prints the call's answer
slow() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "begin" -c "$2" -c "select pg_sleep(2)" -c "commit" 2>&1 \
         | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]|^$' | head -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }; isid() { echo "$1" | grep -qE '^[0-9a-f-]{36}$'; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@lr.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"08:00","end":"22:00"},{"weekday":1,"start":"08:00","end":"22:00"},{"weekday":2,"start":"08:00","end":"22:00"},{"weekday":3,"start":"08:00","end":"22:00"},{"weekday":4,"start":"08:00","end":"22:00"},{"weekday":5,"start":"08:00","end":"22:00"},{"weekday":6,"start":"08:00","end":"22:00"}]'
coach() { local p=$1 c; c=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$p', '{padel}', '{beginner}', 25, now(), true) returning id")
          as "$p" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null; echo "$c"; }
offer() { db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$1', 'individual', 'padel', 60, 25, 1, true) returning id"; }
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
req() { as "$1" "select request_lesson('$2', '$3', $4, null, null, gen_random_uuid())"; }
rev() { db "select rev from lesson_requests where id = '$1'"; }
accq() { echo "select decide_lesson_request('$1', true, null, $(rev "$1"))"; }
lessons_at() { db "select count(*) from lessons where coach_id = '$1' and status = 'scheduled' and lower(during) = $2"; }
CU=$(mk coach_a); C=$(coach "$CU"); O=$(offer "$C")
DU=$(mk coach_b); D=$(coach "$DU"); OD=$(offer "$D")
for i in 1 2 3 4 5 6 7; do eval "P$i=\$(mk p$i)"; done

# X1a: an acceptance and the coach's own lesson at the same time, at once
R=$(req "$P6" "$C" "$O" "$(at 5 '10:00')"); Q=$(accq "$R")
slow "$CU" "select create_lesson('individual', 'padel', $(at 5 '10:00'), 60, 1, null, null, null, '{}'::uuid[], 20, null)" > /tmp/lr_a & sleep 0.5; B=$(as "$CU" "$Q"); wait; A=$(cat /tmp/lr_a)
N=$(db "select count(*) from lessons where coach_id = '$C' and status = 'scheduled' and during && tstzrange($(at 5 '10:00'), $(at 5 '11:00'))")
ok "X1a the coach's own lesson first, the acceptance during it: one lesson (lesson_overlap)" "$(isid "$A" && has "$B" lesson_overlap && [ "$N" = 1 ] && echo yes)" "$A | $B | $N"

# X1b: the acceptance first, the coach's own lesson during it
R=$(req "$P1" "$C" "$O" "$(at 5 '14:00')"); Q=$(accq "$R")
slow "$CU" "$Q" > /tmp/lr_a & sleep 0.5; B=$(as "$CU" "select create_lesson('individual', 'padel', $(at 5 '14:00'), 60, 1, null, null, null, '{}'::uuid[], 20, null)"); wait; A=$(cat /tmp/lr_a)
N=$(db "select count(*) from lessons where coach_id = '$C' and status = 'scheduled' and during && tstzrange($(at 5 '14:00'), $(at 5 '15:00'))")
ok "X1b the acceptance first, the coach's own lesson during it: one lesson (lesson_overlap)" "$(isid "$A" && has "$B" lesson_overlap && [ "$N" = 1 ] && echo yes)" "$A | $B | $N"
echo "lesson races, accept vs own lesson (WS14): $pass passed, $fail failed"
[ $fail = 0 ]
