#!/usr/bin/env bash
# PROTOTYPE §13: privilege changes racing real operations, in separate sessions, on proto_club_roles (rebuilt here).
# Property proved for each change: when the change returns, no operation that relied on the old role can still commit
# afterwards, and every later call (same sign-in, no new token) sees the new role. Reads never block administration.
set -uo pipefail
cd "$(dirname "$0")"
./build.sh >/dev/null || exit 1
DB=proto_club_roles
U(){ printf 'e3000000-0000-4000-8000-%012d' "$1"; }
C(){ printf 'e3000000-0000-4000-8000-0000000000c%d' "$1"; }
now(){ date +%s.%N; }
# q <uid> <sql...>: one transaction as that person; prints results and errors (ERROR: ...)
q(){ local uid=$1; shift
  { echo '\o /dev/null'; echo 'begin;'; echo "select set_config('request.jwt.claim.sub','$uid',true);"; echo 'set local role authenticated;'
    echo '\o'; printf '%s\n' "$@"; echo 'commit;'; } | sudo -u postgres psql -X -At -q -d $DB 2>&1 | sed 's/^psql:<stdin>:[0-9]*: //' ; }
su(){ sudo -u postgres psql -X -At -q -v ON_ERROR_STOP=1 -d $DB -c "$1"; }
pass=0; fail=0
check(){ if [ "$2" = 1 ]; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1 -> $3"; fi; }
A=$(su "select id from clubs where slug='batroun'")
at(){ su "select ((current_date + $1)::timestamp + '$2'::time) at time zone 'Asia/Beirut'"; }
book(){ echo "select staff_book('$A','$(C $1)','$(at $2 $3)','$(at $2 $3)'::timestamptz + interval '1 hour','zz conc',null);"; }

# people: 1 owner, 2 manager, 3 receptionist, 6 receptionist, 7 receptionist, 8 manager, 9 admin, 10 receptionist
su "insert into auth.users (id, phone) select ('e3000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '+9617664000' || lpad(n::text, 2, '0') from generate_series(1, 10) n" >/dev/null
su "update profiles set name = 'zz c', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'e3000000-%'" >/dev/null
su "update profiles set roles = array_append(roles, 'admin') where id = '$(U 9)'" >/dev/null
su "insert into club_staff (club_id, profile_id, role) values ('$A','$(U 1)','owner'),('$A','$(U 2)','manager'),('$A','$(U 3)','receptionist'),('$A','$(U 6)','receptionist'),('$A','$(U 7)','receptionist'),('$A','$(U 8)','manager'),('$A','$(U 10)','receptionist')" >/dev/null
su "insert into courts (id, club_id, name, sport, sort) select ('e3000000-0000-4000-8000-0000000000c' || n)::uuid, '$A', 'zz-c-' || n, 'padel', 980 + n from generate_series(1, 6) n" >/dev/null
su "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select '$A', ('e3000000-0000-4000-8000-0000000000c' || n)::uuid, 127, '00:00', '23:59', 25, 'test' from generate_series(1, 6) n" >/dev/null
su "update clubs set max_upcoming_bookings = 20 where id = '$A'" >/dev/null

# race <name> <op-uid> <op-sql> <change-uid> <change-sql>: the operation holds its transaction 2 s; the change starts 0.5 s in
race(){ local name=$1 ou=$2 osql=$3 cu=$4 csql=$5
  rm -f /tmp/conc_op /tmp/conc_op_end
  ( q "$ou" "$osql" "select pg_sleep(2);" > /tmp/conc_op; now > /tmp/conc_op_end ) &
  sleep 0.5; local t0; t0=$(now)
  CH=$(q "$cu" "$csql"); local t1; t1=$(now); wait
  OP=$(grep -v '^$' /tmp/conc_op | head -1); OPEND=$(cat /tmp/conc_op_end)
  WAITED=$(echo "$t1 - $t0" | bc)
  echo "  $name: operation -> ${OP:0:40} | change -> $CH after ${WAITED}s"
  check "$name: the change succeeded" "$( [[ "$CH" =~ ^(removed|changed|approved)$ ]] && echo 1)" "$CH"
  check "$name: the operation that started first completed" "$( [[ ! "$OP" =~ ERROR ]] && echo 1)" "$OP"
  # the operation's commit is not after the change returned (0.15 s margin for process exit)
  check "$name: nothing relying on the old role committed after the change returned" "$( [ "$(echo "$OPEND <= $t1 + 0.15" | bc)" = 1 ] && echo 1)" "op ended $(echo "$OPEND - $t1" | bc)s after the change"
}

echo "C1 receptionist removed while creating a booking"
race C1 "$(U 3)" "$(book 1 2 10:00)" "$(U 1)" "select club_remove_member('$A','$(U 3)');"
R=$(q "$(U 3)" "$(book 1 2 12:00)"); check "C1: the same sign-in is refused on the next call" "$( [[ "$R" =~ forbidden ]] && echo 1)" "$R"
check "C1: the booking made before the removal stands" "$( [ "$(su "select count(*) from bookings where court_id='$(C 1)' and status='confirmed'")" = 1 ] && echo 1)" ""

echo "C2 manager demoted during a price change"
race C2 "$(U 2)" "select set_club_base_prices('$A', 31, '[]'::jsonb, true);" "$(U 1)" "select club_set_role('$A','$(U 2)','receptionist');"
R=$(q "$(U 2)" "select set_club_base_prices('$A', 32, '[]'::jsonb, true);"); check "C2: the same sign-in cannot change prices any more" "$( [[ "$R" =~ forbidden ]] && echo 1)" "$R"
check "C2: the price change made before the demotion stands" "$( [ "$(su "select count(*) from price_rules where club_id='$A' and price_usd = 31")" -ge 1 ] && echo 1)" ""

echo "C3 receptionist removed during a cancellation"
BK=$(q "$(U 6)" "$(book 2 2 10:00)")
race C3 "$(U 6)" "select club_cancel_booking('$BK', true);" "$(U 1)" "select club_remove_member('$A','$(U 6)');"
check "C3: the cancellation stands" "$( [ "$(su "select status from bookings where id='$BK'")" = cancelled ] && echo 1)" ""
R=$(q "$(U 6)" "select club_cancel_booking('$BK', true);"); check "C3: the same sign-in is refused on the next call" "$( [[ "$R" =~ not_found ]] && echo 1)" "$R"

echo "C4 several privilege changes at once (role change, removal, and the person's own booking)"
rm -f /tmp/c4_*
( q "$(U 1)" "select club_set_role('$A','$(U 7)','manager');" "select pg_sleep(1.5);" > /tmp/c4_a ) &
sleep 0.3; ( q "$(U 9)" "select club_remove_member('$A','$(U 7)');" > /tmp/c4_b ) &
sleep 0.3; ( q "$(U 7)" "$(book 3 2 10:00)" > /tmp/c4_c ) &
wait
echo "  role change -> $(cat /tmp/c4_a | head -1) | admin removal -> $(cat /tmp/c4_b | head -1) | own booking -> $(cut -c1-40 /tmp/c4_c | head -1)"
check "C4: no deadlock, no error in the changes" "$( ! grep -qi 'deadlock\|ERROR' /tmp/c4_a /tmp/c4_b && echo 1)" "$(cat /tmp/c4_a /tmp/c4_b)"
check "C4: applied in order: role change, then removal" "$( [ "$(su "select string_agg(action, ',' order by id) from club_access_log where subject = '$(U 7)' and action in ('role_changed','removed')")" = "role_changed,removed" ] && echo 1)" ""
check "C4: final state: not a member" "$( [ "$(su "select count(*) from club_staff where profile_id = '$(U 7)'")" = 0 ] && echo 1)" ""
check "C4: the booking either committed before the removal or was refused" "$( [[ "$(cat /tmp/c4_c)" =~ ^[0-9a-f-]{36}$|forbidden ]] && echo 1)" "$(cat /tmp/c4_c)"

echo "C5 desk work is not slowed by roles: parallel bookings by one receptionist and by another"
rm -f /tmp/c5_*
( q "$(U 10)" "$(book 4 4 10:00)" "select pg_sleep(1.5);" > /tmp/c5_a ) &
sleep 0.3; t0=$(now); R1=$(q "$(U 10)" "$(book 5 4 10:00)"); t1=$(now); R2=$(q "$(U 8)" "$(book 6 4 10:00)"); t2=$(now); wait
check "C5: the same receptionist's second booking does not wait for the first ($(echo "$t1 - $t0" | bc)s)" "$( [ "$(echo "$t1 - $t0 < 0.5" | bc)" = 1 ] && [[ "$R1" =~ ^[0-9a-f-]{36}$ ]] && echo 1)" "$R1"
check "C5: another member's booking does not wait ($(echo "$t2 - $t1" | bc)s)" "$( [ "$(echo "$t2 - $t1 < 0.5" | bc)" = 1 ] && [[ "$R2" =~ ^[0-9a-f-]{36}$ ]] && echo 1)" "$R2"

echo "C6 ownership transfer approved while the previous owner reads the financial report"
q "$(U 1)" "select request_ownership_transfer('$A','$(U 8)','manager');" > /tmp/c6_t; T=$(head -1 /tmp/c6_t)
q "$(U 8)" "select accept_ownership_transfer('$T');" >/dev/null
rm -f /tmp/c6_r
( q "$(U 1)" "select 'before:' || count(*) from payments_summary(null) where club_id = '$A';" "select pg_sleep(1.5);" "select 'after:' || count(*) from payments_summary(null) where club_id = '$A';" > /tmp/c6_r ) &
sleep 0.4; t0=$(now); R=$(q "$(U 9)" "select approve_ownership_transfer('$T', true, 'checked');"); t1=$(now); wait
echo "  approval -> $R after $(echo "$t1 - $t0" | bc)s | report reads: $(tr '\n' ' ' < /tmp/c6_r)"
check "C6: approval is not blocked by an open report" "$( [ "$R" = approved ] && [ "$(echo "$t1 - $t0 < 0.5" | bc)" = 1 ] && echo 1)" "$R"
check "C6: the open report's next statement no longer shows the club" "$( grep -q '^before:1$' /tmp/c6_r && grep -q '^after:0$' /tmp/c6_r && echo 1)" "$(cat /tmp/c6_r)"

echo "== $pass passed, $fail failed"
[ "$fail" = 0 ]
