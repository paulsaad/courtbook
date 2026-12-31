#!/usr/bin/env bash
# The staging exposure audit (supabase/staging/exposure_audit.sql) on a copy of club090 (s9) with s10 and later:
#   E1 test accounts only (a plus-address of the contact mailbox organises an open game): X1–X8 all ok
#   E2 a REAL account organises an upcoming open game: X4 and X5 FAIL and name only its id prefix (no name, no email)
#   E3 a REAL account is a listed coach: X8 FAILS
#   E4 the audit writes nothing (read-only transaction), so the database is unchanged by running it
#   E5 coverage after onboarding and joining (Paul, 19 Dec): a second real account (not the organiser) has joined the real
#      game and written in its chat. A new tester then onboards (18+ answer, community rules, a level) and joins that
#      game, and everything the tester can now actually reach of real people (player_names over every account,
#      can_see_player_photo over every account, the game's chat authors, my_recent_players) is computed AS the tester.
#      Every real account reached must be in the audit's X5 list (taken before the tester joined), and every real
#      chat message read must be counted in X6: the audit's model covers the access a tester gains after joining,
#      the organiser and the other participants alike
#   PSQL="sudo -u postgres psql" bash supabase/tests/staging/exposure_audit.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=exposure_t; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-9]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/ex.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/ex.err; exit 2; }
done
pass=0; fail=0; ok() { echo "PASS $1"; pass=$((pass+1)); }; no() { echo "FAIL $1"; fail=$((fail+1)); }
audit() { $PSQL -X -At -F '|' -d $T -c "set default_transaction_read_only = on" -f supabase/staging/exposure_audit.sql 2>&1 | grep '|'; }
row() { echo "$1" | awk -F'|' -v k="$2" 'index($1, k) == 1 { print $2 "|" $3 }'; }
snap() { db "select (select count(*) from matches) || '/' || (select count(*) from bookings) || '/' || (select count(*) from profiles) || '/' || (select count(*) from coaches)"; }
# the club090 template holds earlier test games and coaches; only data reachable now counts. Make the template's own
# accounts' upcoming open games and listed coaches unreachable first, so E1 measures the fixture alone.
db "update matches set status = 'cancelled' where status = 'open' and start_at > now();
    update coaches set active = false" >/dev/null
CLUB=$(db "select id from clubs where active and fixture_retired_at is null order by is_demo, name limit 1")
TST=$(db "insert into auth.users (id, email) values (gen_random_uuid(), 'matchslot.contact+ex-test@gmail.com') returning id")
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$TST', true); select confirm_age(true, 'web'); select accept_community_rules();
    select set_player_level('padel', 4);
    select post_match('$CLUB', 'padel', now() + interval '2 days', now() + interval '2 days 90 minutes', 2, 6, 3, 'a test game', null, 'open'); commit" >/dev/null
[ "$(db "select count(*) from matches where organizer_id = '$TST' and status = 'open'")" = 1 ] || { echo "the test game could not be posted"; exit 2; }
S0=$(snap); A=$(audit)
bad=$(echo "$A" | awk -F'|' '$2 != "t" { print $1 }')
[ -z "$bad" ] && [ "$(row "$A" X3 | cut -d'|' -f1)" = t ] && ok "E1 test accounts only: every row ok ($(row "$A" X3 | cut -d'|' -f2 | cut -c1-60)…)" || no "E1 $bad"
R=$(db "insert into auth.users (id, email) values ('aaaaaaaa-0000-4000-8000-0000000000e1', 'someone.real@example.org') returning id")
db "update profiles set name = 'Real Person' where id = '$R'" >/dev/null
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$R', true); select confirm_age(true, 'web'); select accept_community_rules();
    select set_player_level('padel', 4);
    select post_match('$CLUB', 'padel', now() + interval '3 days', now() + interval '3 days 90 minutes', 2, 6, 3, 'a real game', null, 'open'); commit" >/dev/null
A=$(audit)
x4=$(row "$A" X4); x5=$(row "$A" "X5 REAL")
[ "${x4%%|*}" = f ] && [ "${x5%%|*}" = f ] && echo "$x5" | grep -q aaaaaaaa && ! echo "$A" | grep -q -e "Real Person" -e "someone.real" \
  && ok "E2 a real organiser: X4 and X5 fail, by id prefix only (no name, no email)" || no "E2 $x4 | $x5"
db "insert into coaches (profile_id, sports, levels, price_usd, active, independent_at, whatsapp) values ('$R', '{padel}', '{beginner}', 10, true, now(), '+96170000000')" >/dev/null
A=$(audit); x8=$(row "$A" X8)
[ "${x8%%|*}" = f ] && echo "$x8" | grep -q "account aaaaaaaa, WhatsApp" && ! echo "$A" | grep -q "96170000000" && ok "E3 a real listed coach: X8 fails, no number printed" || no "E3 $x8"
S1=$(snap); audit >/dev/null; [ "$(snap)" = "$S1" ] && ok "E4 the audit changes nothing" || no "E4 $S1 / $(snap)"

# E5: coverage after onboarding and joining
R2=$(db "insert into auth.users (id, email) values ('bbbbbbbb-0000-4000-8000-0000000000e2', 'second.real@example.org') returning id")
db "update profiles set name = 'Second Real' where id = '$R2'" >/dev/null
GAME=$(db "select id from matches where organizer_id = '$R' and status = 'open' limit 1")
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$R2', true); select confirm_age(true, 'web'); select accept_community_rules();
    select set_player_level('padel', 4); select join_match('$GAME'); commit" >/dev/null
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$R2', true);
    insert into match_messages (match_id, profile_id, body) values ('$GAME', '$R2', 'see you there'); commit" >/dev/null
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$R', true);
    insert into match_messages (match_id, profile_id, body) values ('$GAME', '$R', 'court booked'); commit" >/dev/null
A=$(audit); x5=$(row "$A" "X5 REAL"); x6=$(row "$A" "X6 chat")
PRED=$(echo "${x5#*|}" | sed 's/^[0-9]*: //' | tr ',' '\n' | tr -d ' ' | grep -v '^-$' | sort)
TU=$(db "insert into auth.users (id, email) values (gen_random_uuid(), 'matchslot.contact+ex-tester@gmail.com') returning id")
REALS=$(db "select array_agg(id)::text from auth.users where not (coalesce(email, '') like '%@courtbook.test' or coalesce(email, '') ~ '^matchslot\\.contact\\+[a-z0-9-]+@gmail\\.com$')")
ALL=$(db "select array_agg(id)::text from profiles")
REACH=$(db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$TU', true);
    select confirm_age(true, 'web'); select accept_community_rules(); select set_player_level('padel', 4); select join_match('$GAME');
    select set_config('ex.names', coalesce((select string_agg(x.id::text, ',') from (
      select id from player_names('$ALL'::uuid[])
      union select profile_id from match_messages where match_id = '$GAME'
      union select profile_id from my_recent_players()) x), ''), false);
    reset role;
    select coalesce(string_agg(left(x.id::text, 8), ',' order by x.id), '-') from (
      select unnest(string_to_array(nullif(current_setting('ex.names'), ''), ',')::uuid[]) id
      union select p from unnest('$ALL'::uuid[]) p where can_see_player_photo('$TU', p)) x
     where x.id <> '$TU' and x.id = any('$REALS'::uuid[]);
    rollback" 2>&1 | grep -v -e '^BEGIN' -e '^SET' -e '^ROLLBACK' -e '^RESET' | tail -1)
MSGS=$(db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$TU', true);
    select confirm_age(true, 'web'); select accept_community_rules(); select set_player_level('padel', 4); select join_match('$GAME');
    select count(*) from match_messages where match_id = '$GAME' and deleted_at is null and profile_id = any('$REALS'::uuid[]); rollback" 2>&1 | grep -E '^[0-9]+$' | tail -1)
GOT=$(echo "$REACH" | tr ',' '\n' | grep -v '^-$' | sort)
MISSING=$(comm -13 <(echo "$PRED") <(echo "$GOT") | grep -v '^$')
X6N=$(echo "${x6#*|}" | grep -oE '^[0-9]+')
[ -n "$GOT" ] && [ -z "$MISSING" ] && echo "$GOT" | grep -q "^aaaaaaaa" && echo "$GOT" | grep -q "^bbbbbbbb" && [ "$MSGS" -le "$X6N" ] && [ "$MSGS" -ge 2 ] \
  && ok "E5 after onboarding and joining, everything reached of real people (organiser and other participant: $(echo $GOT | tr '\n' ' '); $MSGS chat messages) was predicted by X5/X6" \
  || no "E5 predicted [$(echo $PRED | tr '\n' ' ')] X6 $X6N, reached [$(echo $GOT | tr '\n' ' ')] messages $MSGS, missing [$MISSING]"
# E6 (23 Dec, Paul's clean-up): a real player joins a TEST-organised game and writes once. X5d names that game (club,
# Lebanon time, organiser test, the real player and 1 live message). After deleting the message and leaving: X5 no longer
# lists the player, X6 counts nothing, X5d shows "none" and "0 live / 1 deleted", X6b counts it, and a tester who joins
# then really does see the author's name on the deleted message (body empty) - the reason X6b exists. No name printed.
R3=$(db "insert into auth.users (id, email) values ('cccccccc-0000-4000-8000-0000000000e3', 'third.real@example.org') returning id")
db "update profiles set name = 'Third Real' where id = '$R3'" >/dev/null
TG=$(db "select id from matches where organizer_id = '$TST' and status = 'open' limit 1")
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$R3', true); select confirm_age(true, 'web'); select accept_community_rules();
    select set_player_level('padel', 4); select join_match('$TG'); commit" >/dev/null
MID=$(db "insert into match_messages (match_id, profile_id, body) values ('$TG', '$R3', 'hello from a real account') returning id")
A=$(audit); d=$(row "$A" X5d)
echo "$d" | grep -q "${TG:0:8} at .*organiser ${TST:0:8} (test), REAL players: cccccccc, REAL messages: 1 live / 0 deleted (by cccccccc)" \
  && echo "$(row "$A" "X5 REAL")" | grep -q cccccccc && ok "E6a X5d names the game, its club and time, the real player and 1 live message" || no "E6a $d"
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$R3', true); select delete_match_message('$MID'); select leave_match('$TG'); commit" >/dev/null
A=$(audit); d=$(row "$A" X5d); x6b=$(row "$A" X6b)
SEEN=$(db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$TU', true);
    select join_match('$TG');
    select name || '|' || deleted::text || '|' || length(body) from conversation_messages('$TG', null, null, 50) where profile_id = '$R3'; rollback" 2>&1 | grep -E '\|' | tail -1)
# from stage s15 (0166 applied: the suite applies every 016x migration) the name is no longer shown: X6b reports 0 and
# the joining tester reads no row naming the author; before s15, X6b counts it and the name is seen (the old exposure)
if [ -e supabase/migrations/0166_chat_deleted_author.sql ]; then WANT6B="0 messages: deleted messages carry no author (0166); 1 deleted by REAL accounts in 1 games"; WANTSEEN=""
else WANT6B="1 messages in 1 games"; WANTSEEN="Third Real|true|0"; fi
! echo "$(row "$A" "X5 REAL")" | grep -q cccccccc && echo "$d" | grep -q "${TG:0:8} at .*REAL players: none, REAL messages: 0 live / 1 deleted (by cccccccc)" \
  && [ "${x6b#*|}" = "$WANT6B" ] && [ "$SEEN" = "$WANTSEEN" ] && ! echo "$A" | grep -q -e "Third Real" -e "hello from" \
  && ok "E6b after delete + leave: not in X5, text gone; X6b and what a joining tester sees match the stage (seen: [$SEEN])" \
  || no "E6b X5d [$d] X6b [$x6b] seen [$SEEN]"
echo "exposure audit: $pass passed, $fail failed"; [ $fail = 0 ]
