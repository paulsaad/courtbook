#!/usr/bin/env bash
# docs/ops/switches/sports-on.sql on a rolled-out copy of production: 12 sports, each usable exactly as approved; then off again.
# LOCAL ONLY:  sudo -u postgres bash supabase/tests/promotion/sports_on.sh
set -u; cd "$(dirname "$0")/../../.."; SRC=${SRC:-prod_rollout_77}; T=sports_on; D=docs/ops/switches; bad=0
psql -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
q() { psql -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=terse -d $T "$@" 2>&1; }; ok() { if [ "$2" = 0 ]; then echo "ok   $1"; else echo "FAIL $1: ${3:-}"; bad=1; fi; }
as() { psql -X -q -At -v VERBOSITY=terse -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, false)" -c "$2" 2>&1 | sed -n '2,$p' | tail -1; }
n() { q -c "select count(*) from sports where active and code::text <> 'other'"; }
[ "$(n)" = 7 ]; ok "production starts with 7 on, table tennis and the four new ones off" $? "$(n)"
q -c "create schema staging_meta; create table staging_meta.applied (name text)"; out=$(q -f $D/sports-on.sql); grep -q "this is staging" <<<"$out" && [ "$(n)" = 7 ]; ok "refused on staging" $? "$out"; q -c "drop schema staging_meta cascade"
q -c "update sports set has_games = true, facility = 'court' where code::text = 'yoga'"; out=$(q -f $D/sports-on.sql); grep -q "not the approved ones" <<<"$out" && [ "$(n)" = 7 ]; ok "refused when a rule isn't the approved one" $? "$out"; q -c "update sports set has_games = false, facility = null where code::text = 'yoga'"
out=$(q -f $D/sports-on.sql); [ "$(grep -c '|on|' <<<"$out")" = 12 ] && [ "$(n)" = 12 ]; ok "12 on, each with an English and an Arabic name" $? "$out"
[ "$(q -f $D/sports-on.sql | grep -c '|on|')" = 12 ]; ok "a second run changes nothing" $?
mk() { local i; i=$(q -c "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@on.test', now()) returning id"); q -c "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$i'"; echo "$i"; }
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
U=$(mk coach); P=$(mk player); P2=$(mk player2)
C=$(q -c "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$U', '{padel}', '{beginner}', 25, now(), true) returning id")
K=$(q -c "insert into clubs (name, slug, open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, payment_mode, service_fee_usd) values ('On club', 'on-club', '08:00', '22:00', 30, 60, 120, 'at_desk', 0) returning id")
q -c "insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, label) values ('$K', 127, '08:00', '22:00', 12, 'All day')"
as "$U" "update coaches set sports = array['padel','personal_training','yoga','skiing','swimming','table_tennis']::sport[] where profile_id = auth.uid()" >/dev/null
CL=$(q -c "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P', 'p') returning id"); h=7
for s in personal_training yoga skiing swimming table_tennis; do h=$((h+2))
  o=$(as "$U" "select save_coach_offering(null, 'group', '$s', 60, 15, 8)::text"); l=$(as "$U" "select create_lesson('group', '$s', $(at 6 "$h:00"), 60, 8, null, 'A place', null, array['$CL']::uuid[], 15, null)::text")
  [[ "$o" =~ ^[0-9a-f-]{36}$ ]] && [ "$(q -c "select count(*) from lessons where sport::text = '$s'")" = 1 ]; ok "$s: a coach offers it and gives a lesson" $? "$o | $l"
  k=$(q -c "insert into courts (club_id, name, sport) values ('$K', '$s 1', '$s') returning id"); g=$(as "$P" "select post_match('$K', '$s', $(at 4 '18:00'), $(at 4 '19:00'), null, null, 2, 'x', null)::text"); v=$(as "$P" "select set_player_level('$s', 2)::text")
  case $s in
    swimming) S=$k; [[ "$k" =~ ^[0-9a-f-]{36}$ ]] && grep -q sport_no_games <<<"$g" && ! grep -q sport_no <<<"$v" ;;
    table_tennis) [[ "$k" =~ ^[0-9a-f-]{36}$ && "$g" =~ ^[0-9a-f-]{36}$ ]] && ! grep -q sport_no <<<"$v" ;;
    skiing) grep -q sport_no_courts <<<"$k" && grep -q sport_no_games <<<"$g" && ! grep -q sport_no <<<"$v" ;;
    *) grep -q sport_no_courts <<<"$k" && grep -q sport_no_games <<<"$g" && grep -q sport_no_levels <<<"$v" ;;
  esac; ok "$s: courts, games and levels exactly as approved" $? "$k | $g | $v"; done
b() { as "$1" "select reserve_quoted('$S', $(at 3 '10:00'), $(at 3 '11:00'), gen_random_uuid(), booking_quote('$S', $(at 3 '10:00'), $(at 3 '11:00')))::text"; }
o1=$(b "$P"); o2=$(b "$P2"); grep -q '"booking' <<<"$o1" && grep -q slot_taken <<<"$o2"; ok "swimming: a lane is booked once, the second player is refused" $? "$o1 | $o2"
q -f $D/sports-new-OFF.sql >/dev/null; [ "$(n)" = 8 ] && [ "$(q -c "select count(*) from lessons where sport::text in ('yoga','swimming','skiing','personal_training')")" = 4 ] && [ "$(q -c "select count(*) from bookings where court_id = '$S' and status = 'confirmed'")" = 1 ]; ok "off again: 8 left, lessons and the lane booking stay" $?
o=$(as "$U" "select save_coach_offering(null, 'group', 'yoga', 60, 15, 8)::text"); grep -qE "sport_inactive|coach_sport_unknown|sport_no" <<<"$o"; ok "off again: a new yoga offer is refused" $? "$o"
psql -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1; [ $bad = 0 ] && echo "SPORTS ON: PASS" || { echo "SPORTS ON: FAIL"; exit 1; }
