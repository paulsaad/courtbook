#!/usr/bin/env bash
# §13 races, separate sessions, on the database test.sql left behind (run test.sh). Two receptionists record the full
# amount for one booking at the same moment; cash racing an online confirmation of the same booking.
set -uo pipefail
DB=proto_club_roles; pass=0; fail=0
q(){ local uid=$1; shift
  { echo '\o /dev/null'; echo 'begin;'; echo "select set_config('request.jwt.claim.sub','$uid',true);"; echo 'set local role authenticated;'
    echo '\o'; printf '%s\n' "$@"; echo 'commit;'; } | sudo -u postgres psql -X -At -q -d $DB 2>&1 | sed 's/^psql:<stdin>:[0-9]*: //' ; }
su(){ sudo -u postgres psql -X -At -q -v ON_ERROR_STOP=1 -d $DB -c "$1"; }
check(){ if [ "$2" = 1 ]; then pass=$((pass+1)); echo "PASS $1"; else fail=$((fail+1)); echo "FAIL $1 -> $3"; fi; }
U(){ printf 'e7000000-0000-4000-8000-%012d' "$1"; }
CLUB=$(su "select id from clubs where slug = 'zz-money'")
C=$(su "select id from courts where club_id = '$CLUB' order by sort limit 1")
at(){ su "select ((current_date + $1)::timestamp + '$2'::time) at time zone 'Asia/Beirut'"; }
B=$(q "$(U 3)" "select staff_book('$CLUB', '$C', '$(at 5 16:00)', '$(at 5 16:00)'::timestamptz + interval '1 hour', 'zz race', null);")
q "$(U 3)" "select open_cash_session('$CLUB', 0);" >/dev/null 2>&1; q "$(U 4)" "select open_cash_session('$CLUB', 0);" >/dev/null 2>&1
rm -f /tmp/rm_*
( q "$(U 3)" "select outstanding_cents from record_reception_payment('$B', 2000, 'cash', gen_random_uuid());" "select pg_sleep(1);" > /tmp/rm_a ) &
sleep 0.2; ( q "$(U 4)" "select outstanding_cents from record_reception_payment('$B', 2000, 'cash', gen_random_uuid());" > /tmp/rm_b ) & wait
R="$(cat /tmp/rm_a | head -1) | $(cat /tmp/rm_b | head -1)"
check "M1 two receptionists record the full amount at once: one is recorded, the other is told nothing is owed" "$( [[ "$R" =~ ^0\ \|\ .*more_than_owed ]] && echo 1)" "$R"
check "M1b exactly one payment row, \$20" "$( [ "$(su "select count(*) || ':' || sum(amount_cents) from club_ledger where booking_id = '$B'")" = "1:2000" ] && echo 1)" "$(su "select count(*) from club_ledger where booking_id = '$B'")"
# cash racing an online confirmation: the same booking held online (court and fee), confirmed while the desk records cash
su "update clubs set payment_mode = 'simulated' where id = '$CLUB'" >/dev/null
H=$(q "$(U 6)" "select booking_id || '|' || payment_id || '|' || total_usd from hold_slot('$CLUB', '$C', '$(at 6 16:00)', '$(at 6 16:00)'::timestamptz + interval '1 hour', gen_random_uuid());")
( sudo -u postgres psql -X -At -q -d $DB -c "begin; set local role service_role; select confirm_payment('$(echo $H | cut -d'|' -f2)', 'SIM-race', $(echo $H | cut -d'|' -f3)); select pg_sleep(1); commit;" > /tmp/rm_c 2>&1 ) &
sleep 0.2; R=$(q "$(U 3)" "select outstanding_cents from record_reception_payment('$(echo $H | cut -d'|' -f1)', 2000, 'cash', gen_random_uuid());"); wait
su "update clubs set payment_mode = 'at_desk' where id = '$CLUB'" >/dev/null
check "M2 cash recorded while the online payment is being confirmed: refused (pending: nothing owed at the club; then paid online)" "$( [[ "$R" =~ more_than_owed|paid_online ]] && echo 1)" "$R"
check "M2b the booking ends paid online, with no club ledger entry" "$( [ "$(su "select (select status from payments where booking_id = '$(echo $H | cut -d'|' -f1)') || ':' || (select count(*) from club_ledger where booking_id = '$(echo $H | cut -d'|' -f1)')")" = "paid:0" ] && echo 1)" ""
echo "== $pass passed, $fail failed"; [ "$fail" = 0 ]
