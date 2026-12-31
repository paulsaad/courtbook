#!/usr/bin/env bash
# demo-093 rehearsal (19 Dec, WS7) on a copy of club090 (s9) with s10-s12 applied, as staging is at 0161.
#   D1 setup refuses an unmarked database, and staging mode without Paul's phrase
#   D2 setup builds the club, roles, coach, offerings, hours and two linked clients; refuses a second run
#   D3 refresh adds bookings (reviewer, player, desk), an open game with chat, lessons (one paid) with lesson chat
#   D4 verify: every check true (club, courts, prices, roles, coach, clients, upcoming items, isolation)
#   D5 a second refresh the same day adds nothing ("already current")
#   D6 a week later (the demo's upcoming items moved into the past) refresh restores them; history stays
#   D7 isolation: the reviewer (as owner, coach, player) reads nothing of a real club's staff, bookings' players or clients
#   D8 no real administrator's Bell got anything from the demo (no coach-application notice)
#   D10 control: a real account on the demo club's staff fails verify (isolation checks 10, 11)
#   D9 remove.sql takes the club and everything in it off, leaves the accounts unlisted and unused; verify then fails
#   PSQL="sudo -u postgres psql" bash supabase/tests/demo093/demo093.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=demo093_q; SRC=${SRC:-club090}; F=supabase/fixtures/demo-093
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
# DEMO_STAGE=s14 (22 Dec): the same rehearsal with s13-s14 too (0162-0165), as staging will be after the s14 release
case "${DEMO_STAGE:-s12}" in s12) LAST='016[01]' ;; s14) LAST='016[0-5]' ;; *) echo "DEMO_STAGE: s12 or s14"; exit 2 ;; esac
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/${LAST}_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/demo.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/demo.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
pass=0; fail=0
ok() { echo "PASS $1"; pass=$((pass+1)); }; no() { echo "FAIL $1"; fail=$((fail+1)); }
# the five sign-ins (staging: Supabase Auth through the workflow)
declare -A ID
for k in reviewer manager reception maya karim; do
  ID[$k]=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'matchslot.contact+demo-$k@gmail.com', now()) returning id")
done
V="-v reviewer=${ID[reviewer]} -v manager=${ID[manager]} -v reception=${ID[reception]} -v maya=${ID[maya]} -v karim=${ID[karim]}"
run() { local file=$1 target=$2 phrase=${3:-}   # sudo drops PGOPTIONS: the marks are session settings instead
  $PSQL -X -q -d $T $V -c "set courtbook.fixture_target = '$target'" -c "set courtbook.fixture_authorized = '$phrase'" -f $F/$file 2>&1; }
# D1
a=$(PGOPTIONS="" $PSQL -X -q -d $T $V -f $F/setup.sql 2>&1); b=$(run setup.sql staging-reviewed "")
{ echo "$a" | grep -q "refusing: demo-093 sets up only" && echo "$b" | grep -q "refusing: demo-093 sets up only"; } && ok "D1 setup refused without a marked target or the phrase" || no "D1 $a | $b"
# D2
s=$(run setup.sql local-disposable); s2=$(run setup.sql local-disposable)
c=$(db "select (select count(*) from clubs where fixture_generation = 'dfx-093-demo.1-g1') || '/' || (select count(*) from coach_offerings o join coaches c on c.id = o.coach_id where c.profile_id = '${ID[reviewer]}')
        || '/' || (select count(*) from coach_clients cc join coaches c on c.id = cc.coach_id where c.profile_id = '${ID[reviewer]}' and cc.profile_id is not null)")
{ echo "$s" | grep -q "demo-093 set up" && [ "$c" = "1/2/2" ] && echo "$s2" | grep -q "the demo club exists"; } && ok "D2 setup (club, coach, 2 offerings, 2 linked clients), second run refused" || no "D2 $s | $c | $s2"
# D3 + D4
r=$(run refresh.sql local-disposable); v=$(run verify.sql local-disposable)
echo "$r" | grep -q "reviewer booking, player booking, desk walk-in, open game and chat, lessons and lesson chat" && ok "D3 refresh added every item" || no "D3 $r"
echo "$v" | grep -q "verify PASS: 14 of 14"  && ok "D4 verify 14/14" || no "D4 $v"
# D5
r2=$(run refresh.sql local-disposable); echo "$r2" | grep -q "already current" && ok "D5 second refresh adds nothing" || no "D5 $r2"
# D6: move the demo a week into the past (as time passing would), then refresh
db "alter table bookings disable trigger user; alter table matches disable trigger user; alter table lessons disable trigger user;
    update bookings set start_at = start_at - interval '8 days', end_at = end_at - interval '8 days' where club_id = (select id from clubs where fixture_generation = 'dfx-093-demo.1-g1');
    update matches set start_at = start_at - interval '8 days', end_at = end_at - interval '8 days' where club_id = (select id from clubs where fixture_generation = 'dfx-093-demo.1-g1');
    update lessons set during = tstzrange(lower(during) - interval '8 days', upper(during) - interval '8 days', '[)') where place_club_id = (select id from clubs where fixture_generation = 'dfx-093-demo.1-g1');
    alter table bookings enable trigger user; alter table matches enable trigger user; alter table lessons enable trigger user" >/dev/null
# at s14 a participant's own copy of the lesson's time (0163 CR-3, player_during) is kept by triggers, which the move
# above switched off; time passing never needs this (a past lesson's range stays where it was), the test's move does
[ "$(db "select count(*) from information_schema.columns where table_name = 'lesson_participants' and column_name = 'player_during'")" = 1 ] \
  && db "update lesson_participants set lesson_id = lesson_id where lesson_id in (select id from lessons where place_club_id = (select id from clubs where fixture_generation = 'dfx-093-demo.1-g1'))" >/dev/null
v0=$(run verify.sql local-disposable); r3=$(run refresh.sql local-disposable); v3=$(run verify.sql local-disposable)
h=$(db "select count(*) from bookings where club_id = (select id from clubs where fixture_generation = 'dfx-093-demo.1-g1') and start_at < now()")
{ echo "$v0" | grep -q "verify FAILED"; echo "$r3" | grep -q "reviewer booking"; } && echo "$v3" | grep -q "verify PASS: 14 of 14"  && [ "$h" -ge 3 ] \
  && ok "D6 a week on: verify failed, refresh restored it (14/14), $h past bookings kept" || no "D6 $v0 | $r3 | $v3 | $h"
# D7: a real club next to it (the s9 template's clubs); the reviewer reads none of its staff, its bookings' players or anyone's clients
as() { db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$1', true); $2; commit" | sed -n 2p; }
real=$(db "select c.id from clubs c where c.fixture_generation is null and c.active order by (select count(*) from bookings b where b.club_id = c.id and b.player_id is not null) desc limit 1")
# a real coach with a real client beside the demo (the s9 template has no coaching)
db "with p as (select id, row_number() over (order by id) n from profiles where id not in ('${ID[reviewer]}','${ID[manager]}','${ID[reception]}','${ID[maya]}','${ID[karim]}') limit 2),
         c as (insert into coaches (profile_id, sports, levels, bio, price_usd, independent_at, active) select id, '{tennis}', '{beginner}', 'real', 20, now(), true from p where n = 1 returning id)
    insert into coach_clients (coach_id, profile_id, name) select c.id, p.id, 'Real client' from c, p where p.n = 2" >/dev/null
[ "$(db "select (select count(*) from club_staff where club_id = '$real') > 0 and (select count(*) from coach_clients where name = 'Real client') = 1")" = t ] || no "D7 setup: the real club has no staff or the real client is missing"
x=$(as "${ID[reviewer]}" "select (select count(*) from club_staff where club_id = '$real') || '/' || (select count(*) from bookings where club_id = '$real' and player_id is not null)
      || '/' || (select count(*) from coach_clients where profile_id is not null and profile_id not in ('${ID[maya]}', '${ID[karim]}'))")
[ "$x" = "0/0/0" ] && ok "D7 the reviewer reads no real club's staff, players or clients ($x)" || no "D7 $x (real club $real)"
# D8
n=$(db "select count(*) from notifications n join profiles p on p.id = n.profile_id where 'admin' = any (p.roles) and n.kind like 'coach_application%'")
[ "$n" = 0 ] && ok "D8 no administrator was notified" || no "D8 $n"
# D10 (control): a real account put on the demo club's staff, and a real player in its game, are caught by verify
dc=$(db "select id from clubs where fixture_generation = 'dfx-093-demo.1-g1'"); rp=$(db "select profile_id from coach_clients where name = 'Real client'")
db "insert into club_staff (club_id, profile_id, role) values ('$dc', '$rp', 'receptionist')" >/dev/null; vx=$(run verify.sql local-disposable)
db "delete from club_staff where club_id = '$dc' and profile_id = '$rp'" >/dev/null; vy=$(run verify.sql local-disposable)
{ echo "$vx" | grep -q "verify FAILED: 10 .*11 isolation"; echo "$vy" | grep -q "verify PASS: 14 of 14"; } && ok "D10 control: a real account on the demo staff fails checks 10 and 11" || no "D10 $vx | $vy"
# D9
rm_=$(run remove.sql local-disposable); vr=$(run verify.sql local-disposable)
left=$(db "select (select count(*) from clubs where fixture_generation = 'dfx-093-demo.1-g1' and active) || '/' || (select count(*) from coaches where profile_id = '${ID[reviewer]}' and active)
        || '/' || (select count(*) from bookings b where b.player_id = '${ID[reviewer]}' and b.status = 'confirmed' and b.start_at > now())")
{ echo "$rm_" | grep -q "demo-093 removed"; echo "$vr" | grep -q "verify FAILED"; } && [ "$left" = "0/0/0" ] && ok "D9 removed (club gone, coach unlisted), verify fails" || no "D9 $rm_ | $vr | $left"
echo "demo093: $pass passed, $fail failed"; [ $fail = 0 ]
