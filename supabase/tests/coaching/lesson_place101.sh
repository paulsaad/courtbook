#!/usr/bin/env bash
# Draft 0173 (WS8 W8-1, 24 Dec) on a copy of club090 (s9) with s10-s14 (0154-0165) and the draft. Local only.
#   P1 before the draft (control): a hidden club is accepted as a lesson request's place, and accepted into a lesson
#   P2 with the draft: a request at a hidden club is refused (place_unavailable); at an open club it is created
#   P3 a request sent while the club was open, the club hidden before the coach answers: accept refused, no lesson
#   P4 a coach's own lesson (create_lesson) at a hidden club refused; with no club place it is created as before
#   P5 a lesson moved onto a hidden club refused; other changes to a lesson at a club hidden later still work
#   P6 the helper is not callable by any client role
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/lesson_place101.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lplace101; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lp101.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lp101.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@lp.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"08:00","end":"22:00"},{"weekday":1,"start":"08:00","end":"22:00"},{"weekday":2,"start":"08:00","end":"22:00"},{"weekday":3,"start":"08:00","end":"22:00"},{"weekday":4,"start":"08:00","end":"22:00"},{"weekday":5,"start":"08:00","end":"22:00"},{"weekday":6,"start":"08:00","end":"22:00"}]'
coach() { local p=$1 c; c=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$p', '{padel}', '{beginner}', 25, now(), true) returning id")
          as "$p" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null; echo "$c"; }
offer() { db "insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity, active) values ('$1', 'individual', 'padel', 60, 25, 1, true) returning id"; }
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
req() { as "$1" "select request_lesson('$2', '$3', $4, $5, null, gen_random_uuid())"; }
acc() { as "$1" "select decide_lesson_request('$2', true, null, $(db "select rev from lesson_requests where id = '$2'"))"; }
CLUBS=$(db "select string_agg(id::text, ' ' order by name) from (select id, name from clubs where active and fixture_retired_at is null order by name limit 2) x")
K1=${CLUBS% *}; K2=${CLUBS#* }
CU=$(mk coach); C=$(coach "$CU"); O=$(offer "$C")
db "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K1', 'approved'), ('$C', '$K2', 'approved')" >/dev/null
P1=$(mk p1); P2=$(mk p2); P3=$(mk p3)
hide() { db "update clubs set active = false where id = '$1'" >/dev/null; }; show() { db "update clubs set active = true where id = '$1'" >/dev/null; }

# P1 control, before the draft
hide "$K1"; RA=$(req "$P1" "$C" "$O" "$(at 3 '10:00')" "'$K1'"); LA=$(acc "$CU" "$RA")
ok "P1 control (no draft): a hidden club taken as the place, and accepted into a lesson" "$(echo "$RA" | grep -qE '^[0-9a-f-]{36}$' && echo "$LA" | grep -qE '^[0-9a-f-]{36}$' && echo yes)" "$RA | $LA"
db "update lessons set status = 'cancelled' where id = '$LA'" >/dev/null 2>&1; show "$K1"
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/101-coaching-place/0173_lesson_place_active.sql >/dev/null 2>/tmp/lp101.err || { echo "0173 did not apply"; grep -m3 ERROR /tmp/lp101.err; exit 2; }

hide "$K2"; RB=$(req "$P2" "$C" "$O" "$(at 4 '10:00')" "'$K2'"); RC=$(req "$P2" "$C" "$O" "$(at 4 '12:00')" "'$K1'")
ok "P2 a request at a hidden club refused (place_unavailable); at an open club created" "$(has "$RB" place_unavailable && echo "$RC" | grep -qE '^[0-9a-f-]{36}$' && echo yes)" "$RB | $RC"
RD=$(req "$P3" "$C" "$O" "$(at 5 '10:00')" "'$K1'"); hide "$K1"; LD=$(acc "$CU" "$RD")
N=$(db "select count(*) from lessons where coach_id = '$C' and status <> 'cancelled' and lower(during) = $(at 5 '10:00')")
ok "P3 the club hidden after the request: accept refused, no lesson" "$(has "$LD" place_unavailable && [ "$N" = 0 ] && echo yes)" "$LD | $N"
show "$K1"
CL=$(as "$CU" "select create_lesson('individual', 'padel', $(at 6 '10:00'), 60, 1, '$K2', null, null, '{}'::uuid[], 20, null)")
CN=$(as "$CU" "select create_lesson('individual', 'padel', $(at 6 '12:00'), 60, 1, null, null, null, '{}'::uuid[], 20, null)")
ok "P4 a coach's own lesson at a hidden club refused; with no club place created" "$(has "$CL" place_unavailable && echo "$CN" | grep -qE '^[0-9a-f-]{36}$' && echo yes)" "$CL | $CN"
LM=$(as "$CU" "select create_lesson('individual', 'padel', $(at 7 '10:00'), 60, 1, '$K1', null, null, '{}'::uuid[], 20, null)")
MV=$(db "update lessons set place_club_id = '$K2' where id = '$LM'" 2>&1); hide "$K1"
NOTE=$(db "update lessons set note = 'changed while the club is hidden' where id = '$LM'" 2>&1)
ok "P5 moving a lesson onto a hidden club refused; other changes to a lesson at a club hidden later still work" "$(has "$MV" place_unavailable && ! has "$NOTE" ERROR && echo yes)" "$MV | $NOTE"
P6=$(as "$P1" "select lesson_place_must_be_open()")
ok "P6 the trigger function is not callable by a client role" "$(has "$P6" 'permission denied' && echo yes)" "$P6"
echo "lesson place 0173 (draft): $pass passed, $fail failed"
[ $fail = 0 ]
