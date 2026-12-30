#!/usr/bin/env bash
# docs/ops/reviewer: the reviewers' club works for the two reviewers and is invisible to everybody else. On a copy of a rolled-out
# database (prod_rollout_rehearsal.sh leaves prod_rollout_<base>). LOCAL ONLY:  sudo -u postgres bash supabase/tests/promotion/reviewer_club.sh
set -u; cd "$(dirname "$0")/../../.."; SRC=${SRC:-prod_rollout_77}; T=reviewer_club; bad=0
psql -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
q() { psql -X -q -At -v VERBOSITY=terse -d $T -c "$1" 2>&1; }; ok() { if [ "$2" = 0 ]; then echo "ok   $1"; else echo "FAIL $1: ${3:-}"; bad=1; fi; }
as() { psql -X -q -At -v VERBOSITY=terse -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false)" -c "$2" 2>&1 | sed -n '2,$p' | tail -1; }
run() { sed -e 's/REPLACE-reviewer-club@example.com/r1@review.test/' -e 's/REPLACE-reviewer-player@example.com/r2@review.test/' docs/ops/reviewer/reviewer-club-setup.sql | psql -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=terse -d $T 2>&1 | tail -1; }
out=$(run); grep -q "no sign-in yet" <<<"$out"; ok "refused before the two sign-ins exist" $? "$out"
for n in 1 2 3; do q "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'r$n@review.test', now())"; done
out=$(run); grep -q "sign in once" <<<"$out"; ok "refused before they answered 18+ and the rules" $? "$out"
q "update profiles set age_confirmed_at = now(), age_confirmed_via = 'app', rules_accepted_at = now(), name = 'x' where id in (select id from auth.users where email like 'r_@review.test')"
out=$(run); [ "$out" = "review club ready|t|t|2|2|f" ]; ok "set up; a visitor doesn't see it" $? "$out"
out=$(run); grep -q "exists already" <<<"$out"; ok "a second run is refused" $? "$out"
O=$(q "select id from auth.users where email = 'r1@review.test'"); P=$(q "select id from auth.users where email = 'r2@review.test'"); S=$(q "select id from auth.users where email = 'r3@review.test'"); K=$(q "select id from clubs where slug = 'matchslot-review'"); C=$(q "select id from courts where club_id = '$K' and sport = 'padel'")
for w in "$O" "$P"; do [ "$(as "$w" "select count(*) from club_discovery() where slug = 'matchslot-review'")" = 1 ]; ok "a reviewer finds the club among the clubs" $?; done
[ "$(as "$S" "select count(*) from club_discovery() where slug = 'matchslot-review'")" = 0 ] && [ "$(as "$S" "select count(*) from clubs where slug = 'matchslot-review'")" = 0 ]; ok "another player doesn't" $?
at="((current_date + 2) + time '10:00') at time zone 'Asia/Beirut'"; en="((current_date + 2) + time '11:00') at time zone 'Asia/Beirut'"
B="select reserve_quoted('$C', $at, $en, gen_random_uuid(), booking_quote('$C', $at, $en))::text"
out=$(as "$S" "$B"); grep -q club_not_found <<<"$out"; ok "another player can't book there, even with the court's id" $? "$out"
out=$(as "$P" "$B"); grep -q '"booking' <<<"$out"; ok "the reviewing player books" $? "$out"
out=$(as "$P" "select cancel_booking(id) from bookings where player_id = '$P'"); [ "$(q "select status from bookings where player_id = '$P'")" = cancelled ]; ok "… and cancels" $? "$out"
G=$(as "$P" "select post_match('$K', 'padel', ((current_date + 3) + time '18:00') at time zone 'Asia/Beirut', ((current_date + 3) + time '19:00') at time zone 'Asia/Beirut', null, null, 2, 'review', null)::text"); [[ "$G" =~ ^[0-9a-f-]{36}$ ]]; ok "the reviewing player posts a game" $? "$G"
out=$(as "$O" "select join_match('$G')::text"); [ "$(q "select count(*) from match_players where match_id = '$G' and profile_id = '$O'")" = 1 ]; ok "the other reviewer joins it" $? "$out"
out=$(as "$S" "select count(*) from open_matches(null, null, now(), now() + interval '10 days')"); [ "$(as "$S" "select count(*) from matches where id = '$G'")" = 0 ]; ok "another player doesn't see the game" $? "$out"
psql -X -q -At -d $T -f docs/ops/reviewer/reviewer-club-pause.sql >/dev/null 2>&1; [ "$(as "$S" "select count(*) from club_discovery() where slug = 'matchslot-review'")" = 0 ] && [ "$(q "select active from clubs where slug = 'matchslot-review'")" = f ]; ok "paused after the review; bookings and accounts stay" $?
psql -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1; [ $bad = 0 ] && echo "REVIEWER CLUB: PASS" || { echo "REVIEWER CLUB: FAIL"; exit 1; }
