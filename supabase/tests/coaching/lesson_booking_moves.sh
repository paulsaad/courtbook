#!/usr/bin/env bash
# Draft 0170 (22 Dec): a court booking linked to a lesson that is moved or shortened. On a copy of club090 (s9) with
# s10-s14 (0154-0165) and the draft applied. Local only.
#   M1 the booking is shortened so it no longer covers the lesson: the link goes, the coach is told ("moved")
#   M2 the booking moves to another court at the same time: the link stays, nobody is told
#   M3 the booking is made longer (still covering): the link stays
#   M4 the booking is cancelled: the link goes, the coach is told ("cancelled") (0159 behaviour kept)
#   M5 control: with 0159's trigger (status only), M1 keeps a link to a booking that no longer covers the lesson
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/lesson_booking_moves.sh   (CONTROL=old for M5 alone)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lbm097; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | tail -1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lbm.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lbm.err; exit 2; }
done
[ "${CONTROL:-}" = old ] || { $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/097-coaching/0170_lesson_booking_moves.sql >/dev/null 2>/tmp/lbm.err || { echo "0170 did not apply"; grep -m3 ERROR /tmp/lbm.err; exit 2; }; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
P=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'lbm-coach@example.test', now()) returning id")
db "update profiles set name = 'Coach M', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$P'" >/dev/null
C=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$P', '{padel}', '{beginner}', 25, now(), true) returning id")
CLUB=$(db "select id from clubs where slug = 'batroun'"); db "update clubs set payment_mode = 'at_desk' where id = '$CLUB'" >/dev/null
read -r CT1 CT2 <<<"$(db "select string_agg(id::text, ' ' order by sort) from (select id, sort from courts where club_id = '$CLUB' and active order by sort limit 2) x")"
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
book() { as "$P" "select booking_id from book_at_desk('$1', $2, $3, gen_random_uuid())"; }
lesson() { as "$P" "select create_lesson('individual', 'padel', $1, 60, 1, '$CLUB', null, '$2', '{}', 20, null)"; }
unlinked() { db "select (booking_id is null)::text || '|' || (select count(*) from notifications n where n.lesson_id = '$1' and n.kind = 'lesson_booking_unlinked' and n.body like '%$2%')::text from lessons where id = '$1'"; }

# M1 shortened: booking 10:00-12:00, lesson 11:00-12:00; the booking becomes 10:00-11:00
B1=$(book "$CT1" "$(at 5 '10:00')" "$(at 5 '12:00')"); L1=$(lesson "$(at 5 '11:00')" "$B1")
db "update bookings set end_at = $(at 5 '11:00') where id = '$B1'" >/dev/null
R1=$(unlinked "$L1" "moved")
if [ "${CONTROL:-}" = old ]; then
  ok "M5 control (0159 trigger): the shortened booking stays linked to a lesson it no longer covers" "$( [ "$R1" = "false|0" ] && echo yes)" "$R1 ($B1 $L1)"
else
  ok "M1 shortened below the lesson: unlinked, the coach told (moved)" "$( [ "$R1" = "true|1" ] && echo yes)" "$R1 ($B1 $L1)"
  # M2 another court, same time
  B2=$(book "$CT1" "$(at 6 '10:00')" "$(at 6 '11:00')"); L2=$(lesson "$(at 6 '10:00')" "$B2")
  db "update bookings set court_id = '$CT2' where id = '$B2'" >/dev/null
  R2=$(db "select (booking_id = '$B2')::text || '|' || (select count(*) from notifications where lesson_id = '$L2')::text from lessons where id = '$L2'")
  ok "M2 moved to another court at the same time: still linked, nobody told" "$( [ "$R2" = "true|0" ] && echo yes)" "$R2"
  # M3 longer
  db "update bookings set end_at = $(at 6 '12:00') where id = '$B2'" >/dev/null
  R3=$(db "select (booking_id = '$B2')::text from lessons where id = '$L2'")
  ok "M3 made longer (still covering): still linked" "$( [ "$R3" = true ] && echo yes)" "$R3"
  # M4 cancelled
  db "update bookings set status = 'cancelled' where id = '$B2'" >/dev/null
  R4=$(unlinked "$L2" "cancelled")
  ok "M4 cancelled: unlinked, the coach told (cancelled), as in 0159" "$( [ "$R4" = "true|1" ] && echo yes)" "$R4"
fi
echo "lesson booking moves 0170 (draft): $pass passed, $fail failed"
[ $fail = 0 ]
