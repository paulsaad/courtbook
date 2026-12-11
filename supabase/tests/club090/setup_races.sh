#!/usr/bin/env bash
# Review of #435 (11 Dec), item 2: approval and publication against concurrent writes, with real concurrent sessions on a
# scratch copy of club090 (build.sh). LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/setup_races.sh
#   R1 an admin's set-up write in progress (a court): approval waits for it, then counts it (approved)
#   R2 an approval in progress: the admin's set-up writes that arrive meanwhile wait, then are refused (the boundary holds)
#   R3 a manager's court removal in progress: admin_set_club_published waits, then refuses (club_not_ready), club hidden
#   R4 the same with the direct update (the 0.8.0 admin page): the same answer
#   R5 an approval in progress: the admin's court update and delete wait, then touch nothing
#   R6 the first owner assigned while another admin approves: approved only with that owner counted
#   R7 a member's role change (it logs: a key-share lock on the club) in progress, then publication: no deadlock
#   R8 the reverse order: publication in progress, then the role change; both finish (setup_stress.sh repeats the mix)
# CONTROL=nolock   the set-up check reads the club without FOR SHARE           → R2 must FAIL (R1 is also held by the
#                  courts→clubs foreign key, which takes a key-share lock on the club row: it passes either way)
# CONTROL=nolock2  club_publish_blockers without its FOR SHARE on courts etc.  → R3, R4 must FAIL
# CONTROL=forupdate admin_set_club_published locks the club FOR UPDATE again     → R9 must FAIL (deadlock)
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
  forupdate) redef admin_set_club_published "from clubs where id = p_club for no key update;" "from clubs where id = p_club for update;" ;;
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

echo "== R5 an approval in progress, then the admin's court update and delete (rows the set-up path would reach)"
C5=$(newclub zz-race-5)
q "insert into courts (club_id, name, sport, active, sort) values ('$C5', 'C1', 'padel', true, 1)" >/dev/null
hold $ADM2 "select admin_approve_club('$C5', 'race')" 3 r5
sleep 1
U=$(timed $ADM "with u as (update courts set name = 'renamed' where club_id = '$C5' returning 1) select count(*) from u")
D=$(as $ADM "with d as (delete from courts where club_id = '$C5' returning 1) select count(*) from d")
wait
chk "R5 the update waited, then touched nothing; the delete (after) touched nothing; the court is intact" \
  "$U $D $(q "select name from courts where club_id = '$C5'")" "0|1 0 C1"

echo "== R6 the first owner being assigned while another admin approves"
C6=$(as $ADM "insert into clubs (name, slug, is_demo) values ('Race 6', 'zz-race-6', false) returning id")
as $ADM "update clubs set town_id = '$TOWN', address = 'Race road', lat = 34.1, lng = 35.65 where id = '$C6'" >/dev/null
as $ADM "select set_club_contact('$C6', '+961 9 541 066', null)" >/dev/null
as $ADM "insert into courts (club_id, name, sport, active, sort) values ('$C6', 'C1', 'padel', true, 1)" >/dev/null
as $ADM "select set_club_base_prices('$C6', 22, '[]'::jsonb, true)" >/dev/null
q "insert into club_staff (club_id, profile_id, role) values ('$C6', '$REC', 'receptionist')" >/dev/null
hold $ADM "select admin_set_club_owner('$C6', '$NEWO', 'race')" 3 r6
sleep 1
A6=$(timed $ADM2 "select admin_approve_club('$C6', 'race')->>'replayed'")
wait
O6=$(q "select count(*) from club_staff where club_id = '$C6' and role = 'owner'")
AP6=$(q "select approved_at is not null from clubs where id = '$C6'")
# never approved without a committed owner: either it waited for the assignment and counted it, or it refused (no owner yet)
case "$A6 $O6 $AP6" in "false|1 1 t"|"ERR club_not_ready|0 1 f"|"ERR club_not_ready|1 1 f") r6=consistent;; *) r6="inconsistent: $A6 $O6 $AP6";; esac
chk "R6 approval during the owner's assignment: approved only with the owner counted ($A6)" "$r6" "consistent"

echo "== R7 a member's role changed (and logged) while the club is published: both finish, no deadlock"
C7=$C1
hold $NEWO "select club_set_role('$C7', '$REC', 'manager')" 3 r7
sleep 1
P7=$(timed $ADM2 "select admin_set_club_published('$C7', true)")
wait
chk "R7 publication waited for the role change, then published; the role changed; no deadlock" \
  "$P7 $(q "select role from club_staff where club_id = '$C7' and profile_id = '$REC'") $(grep -c deadlock /tmp/setup_race_r7)" "published|1 manager 0"

echo "== R8 the reverse order: a publication in progress, then a role change (the change waits, then succeeds)"
q "update clubs set active = false where id = '$C7'" >/dev/null
hold $ADM2 "select admin_set_club_published('$C7', true)" 3 r8
sleep 1
R8=$(timed $NEWO "select club_set_role('$C7', '$REC', 'receptionist') is not null")
wait
chk "R8 the role change ran while the publication held the club (no key lock on staff yet): finished; published; no deadlock" \
  "$(echo "$R8" | cut -d'|' -f1) $(q "select active from clubs where id = '$C7'") $(q "select role from club_staff where club_id = '$C7' and profile_id = '$REC'") $(grep -c deadlock /tmp/setup_race_r8)" "t t receptionist 0"

echo "== R9 the deadlock the stress test found, made deterministic: a staff row locked, publication arrives, then the row's"
echo "   holder logs (a key-share lock on the club row), as club_set_role does"
q "update clubs set active = false where id = '$C7'" >/dev/null
$PSQL -X -q -At -d $T -c "begin; select 1 from club_staff where club_id = '$C7' and profile_id = '$REC' for update; select pg_sleep(2);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason) values ('$NEWO', 'owner', '$C7', '$REC', 'role_changed', 'receptionist', 'receptionist', 'race'); commit;" > /tmp/setup_race_r9 2>&1 &
sleep 1
R9=$(as $ADM2 "select admin_set_club_published('$C7', true)")
wait
chk "R9 both finish: the publication waited for the staff row, the holder's log row was not blocked by the club lock (no deadlock)" \
  "$R9 $(grep -c 'deadlock' /tmp/setup_race_r9) $(q "select active from clubs where id = '$C7'")" "published 0 t"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "SETUP RACES: PASS" || echo "SETUP RACES: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
