#!/usr/bin/env bash
# Swimming lanes through the paths people really use (30 Dec): the app's quote and reserve_quoted, the desk's walk-in and block,
# all at once. A lane is a court row, so the same database rule must hold. LOCAL ONLY, on a scratch copy of club090 + 0154..0178.
#   PSQL="sudo -u postgres psql" bash supabase/tests/activities/lanes.sh
set -u; PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=lanes; W=$(mktemp -d)
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1; rm -rf "$W"' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -v VERBOSITY=terse -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
cd "$(dirname "$0")/../../.."
if [ "$(db "select count(*) from pg_attribute where attrelid = 'sports'::regclass and attname = 'facility'")" = 0 ]; then
  for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-8]_*.sql; do $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$W/e" || { echo "$f did not apply"; grep -m3 ERROR "$W/e"; exit 2; }; done
fi
[ "$(db "select count(*) from sports where facility = 'lane'")" = 1 ] || { echo "$SRC is not at 0177 or later"; exit 2; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@lane.test', now()) returning id"); db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
A=$(mk staff_l); db "update profiles set roles = array_append(roles, 'admin') where id = '$A'" >/dev/null
K=$(db "insert into clubs (name, slug, open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, payment_mode, service_fee_usd) values ('Pool club', 'pool-club-lanes', '08:00', '22:00', 30, 60, 120, 'at_desk', 0) returning id")
X=$(db "insert into courts (club_id, name, sport) values ('$K', 'Lane 0', 'swimming') returning id"); ok "L1 while swimming is off, a club can't add a lane" "$(grep -q sport_inactive <<<"$X" && echo yes)" "$X"
as "$A" "update sports set active = true where code in ('swimming', 'yoga', 'personal_training', 'skiing')" >/dev/null
L1=$(db "insert into courts (club_id, name, sport) values ('$K', 'Lane 1', 'swimming') returning id"); L2=$(db "insert into courts (club_id, name, sport) values ('$K', 'Lane 2', 'swimming') returning id")
db "insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, label) values ('$K', 127, '08:00', '22:00', 12, 'All day')" >/dev/null
R=""; for s in yoga personal_training skiing; do R="$R $(db "insert into courts (club_id, name, sport) values ('$K', 'Room $s', '$s')" | head -1)"; done
ok "L2 yoga, personal training and skiing: a club can't add a court for them" "$( [ "$(grep -o sport_no_courts <<<"$R" | wc -l)" = 3 ] && echo yes)" "$R"
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
reserve() { as "$1" "select reserve_quoted('$2', $(at 3 "$3"), $(at 3 "$4"), gen_random_uuid(), booking_quote('$2', $(at 3 "$3"), $(at 3 "$4")))::text"; }
for i in 1 2 3 4 5 6 7 8; do eval "P$i=$(mk "swim$i")"; done
for i in 1 2 3 4 5 6 7 8; do v=P$i; reserve "${!v}" "$L1" 10:00 11:00 > "$W/$i" & done; wait
n=$(grep -l '"booking' "$W"/[1-8] | wc -l); t=$(grep -l slot_taken "$W"/[1-8] | wc -l)
ok "L3 eight players, one lane, same hour, at the same moment: one booking, seven slot_taken" "$( [ $n = 1 ] && [ $t = 7 ] && [ "$(db "select count(*) from bookings where court_id = '$L1' and status = 'confirmed'")" = 1 ] && echo yes)" "$n booked, $t refused: $(cat "$W"/[1-8] | head -3 | cut -c1-160)"
R=$(reserve "$P2" "$L2" 10:00 11:00); ok "L4 the lane beside it is free at that hour" "$(grep -q '"booking' <<<"$R" && echo yes)" "$R"
R=$(reserve "$P3" "$L1" 10:30 11:30); ok "L5 a half-hour overlap on the same lane is refused" "$(grep -q slot_taken <<<"$R" && echo yes)" "$R"
R=$(reserve "$P3" "$L1" 11:00 12:00); ok "L6 the hour right after is accepted" "$(grep -q '"booking' <<<"$R" && echo yes)" "$R"
( as "$A" "select staff_book('$K', '$L1', $(at 3 14:00), $(at 3 15:00), 'Walk-in', null)" > "$W/s" & reserve "$P4" "$L1" 14:00 15:00 > "$W/p" & as "$A" "select staff_block('$K', '$L1', $(at 3 14:00), $(at 3 15:00), 'Cleaning')" > "$W/b" & wait )
n=$(db "select (select count(*) from bookings where court_id = '$L1' and status = 'confirmed' and start_at = $(at 3 14:00)) + (select count(*) from blocks where court_id = '$L1' and start_at = $(at 3 14:00))")
ok "L7 desk walk-in, player and block on one lane at once: exactly one of them holds it" "$( [ "$n" = 1 ] && echo yes)" "$n: $(cat "$W/s" "$W/p" "$W/b" | cut -c1-120)"
R=$(as "$P5" "select post_match('$K', 'swimming', $(at 4 18:00), $(at 4 19:00), null, null, 2, 'test', null)"); ok "L8 no games for swimming" "$(grep -q sport_no_games <<<"$R" && echo yes)" "$R"
as "$A" "update sports set active = false where code = 'swimming'" >/dev/null
R=$(as "$P1" "select status from bookings where court_id = '$L1' limit 1"); n=$(db "select count(*) from bookings b join courts c on c.id = b.court_id where c.sport = 'swimming' and b.status = 'confirmed'")
R2=$(reserve "$P6" "$L2" 16:00 17:00)
ok "L9 swimming switched off again: the bookings made stay" "$( [ "$n" -ge 4 ] && echo yes)" "$n"; echo "info a new booking on an existing lane while swimming is off: ${R2:0:120}"
echo "swimming lanes: $pass passed, $fail failed"; [ $fail = 0 ]
