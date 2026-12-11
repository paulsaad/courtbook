#!/usr/bin/env bash
# Review of #435 (11 Dec), item 2: approval and publication against concurrent writes, with real concurrent sessions on a
# scratch copy of club090 (build.sh). LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/setup_races.sh
#   R1 an admin's set-up write in progress (a court): approval waits for it, then counts it (approved)
#   R2 an approval in progress: the admin's set-up writes that arrive meanwhile wait, then are refused (the boundary holds)
#   R3 a manager's court removal in progress: admin_set_club_published waits, then refuses (club_not_ready), club hidden
#   R4 the same with the direct update (the 0.8.0 admin page): the same answer
# CONTROL=nolock   the set-up check reads the club without FOR SHARE           → R2 must FAIL (R1 is also held by the
#                  courts→clubs foreign key, which takes a key-share lock on the club row: it passes either way)
# CONTROL=nolock2  club_publish_blockers without its FOR SHARE on courts etc.  → R3, R4 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_races
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -f /tmp/setup_race_*' EXIT
clean() { sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL|^HINT|^SQL function|^BEGIN|^COMMIT|^SET|^ROLLBACK' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" | cut -c1-40 || echo "$o" | tail -1; }; }
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | clean; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | clean; }
# a transaction as <who> that runs <sql>, holds for <s> seconds, then commits (in the background)
hold() { $PSQL -X -q -At -d $T -c "begin; set local role authenticated; set local request.jwt.claim.sub = '$1'; $2; select pg_sleep($3); commit;" > /tmp/setup_race_$4 2>&1 & }
timed() { local t0 t1 r; t0=$(date +%s.%N); r=$(as "$1" "$2"); t1=$(date +%s.%N); echo "$r|$(echo "$t1 - $t0 >= 1.5" | bc)"; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
ADM=c9000000-0000-4000-8000-00000000a005; ADM2=c9000000-0000-4000-8000-00000000a0f2; NEWO=c9000000-0000-4000-8000-00000000a0f3
REC=c9000000-0000-4000-8000-00000000a003
q "insert into auth.users (id, email) values ('$ADM2', 'admin2@club090.test'), ('$NEWO', 'newowner@club090.test')" >/dev/null
q "update profiles set roles = '{player,admin}' where id = '$ADM2'" >/dev/null
redef() { q "do \$\$ declare d text := pg_get_functiondef('$1'::regproc); begin if position(\$x\$$2\$x\$ in d) = 0 then raise exception 'control text not found'; end if; execute replace(d, \$x\$$2\$x\$, \$x\$$3\$x\$); end \$\$"; }
case "${CONTROL:-}" in
  nolock)  redef club_setup_admin_as "perform 1 from clubs where id = p_club and approved_at is null for share;" "perform 1 from clubs where id = p_club and approved_at is null;" ;;
  nolock2) redef club_publish_blockers "perform 1 from courts where club_id = p_club for share;" "null;" ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
TOWN=$(q "select id from towns limit 1")
newclub() {  # <slug>: a club set up by the admin, owner assigned by the admin, a receptionist; no court yet
  local c; c=$(as $ADM "insert into clubs (name, slug, is_demo) values ('Race $1', '$1', false) returning id")
  as $ADM "update clubs set town_id = '$TOWN', address = 'Race road', lat = 34.1, lng = 35.65 where id = '$c'" >/dev/null
  as $ADM "select set_club_contact('$c', '+961 9 541 0$((RANDOM % 90 + 10))', null)" >/dev/null
  as $ADM "select set_club_base_prices('$c', 22, '[]'::jsonb, true)" >/dev/null
  q "insert into club_staff (club_id, profile_id, role) values ('$c', '$REC', 'receptionist')" >/dev/null
  as $ADM "select admin_set_club_owner('$c', '$NEWO', 'race')" >/dev/null
  echo "$c"; }

echo "== R1 a set-up write in progress, then approval"
C1=$(newclub zz-race-1)
chk "R1 setup: only the court is missing (the prices item waits for a court to cover)" "$(as $ADM "select string_agg(item, ',') from club_onboarding_status('$C1') where required and not ok")" "courts,prices"
hold $ADM "insert into courts (club_id, name, sport, active, sort) values ('$C1', 'C1', 'padel', true, 1)" 3 r1
sleep 1
chk "R1 approval waited for the running court write, then approved with it (waited ≥ 1.5 s)" "$(timed $ADM2 "select admin_approve_club('$C1', 'race')->>'replayed'")" "false|1"
wait; chk "R1 the court is there and the club approved" "$(q "select count(*) || ' ' || (approved_at is not null) from courts k join clubs c on c.id = k.club_id where c.id = '$C1' group by c.approved_at")" "1 true"

echo "== R2 an approval in progress, then set-up writes"
C2=$(newclub zz-race-2)
q "insert into courts (club_id, name, sport, active, sort) values ('$C2', 'C1', 'padel', true, 1)" >/dev/null
hold $ADM2 "select admin_approve_club('$C2', 'race')" 3 r2
sleep 1
R=$(timed $ADM "insert into courts (club_id, name, sport, active, sort) values ('$C2', 'C2', 'padel', true, 2)")
chk "R2 a court insert arriving during the approval waited, then was refused" "$(echo "$R" | sed 's/ violates.*|/|/')" "ERR new row|1"
chk "R2 contact and the club row after the approval: refused too; nothing changed" \
  "$(as $ADM "select set_club_contact('$C2', '+961 9 541 999', null)") $(as $ADM "update clubs set address = 'changed' where id = '$C2'") $(q "select count(*) from courts where club_id = '$C2'") $(q "select address from clubs where id = '$C2'")" \
  "ERR forbidden ERR forbidden 1 Race road"
wait

echo "== R3 a court removal in progress, then admin_set_club_published"
hold $NEWO "delete from courts where club_id = '$C2'" 3 r3
sleep 1
chk "R3 publication waited for the running removal, then refused it (no court), and the club stays hidden" \
  "$(timed $ADM "select admin_set_club_published('$C2', true)") $(q "select active from clubs where id = '$C2'")" "ERR club_not_ready|1 f"
wait
echo "== R4 the same with the direct update"
q "insert into courts (club_id, name, sport, active, sort) values ('$C2', 'C1', 'padel', true, 1)" >/dev/null
hold $NEWO "delete from courts where club_id = '$C2'" 3 r4
sleep 1
chk "R4 the direct update waited, then refused the same way (club_not_ready: courts), hidden" \
  "$(timed $ADM "update clubs set active = true where id = '$C2'" | sed 's/: .*|/|/') $(q "select active from clubs where id = '$C2'")" "ERR club_not_ready|1 f"
wait
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "SETUP RACES: PASS" || echo "SETUP RACES: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
