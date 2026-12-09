#!/usr/bin/env bash
# 0110: CourtBook never takes the court price online. A Model 1 (court + fee) payment is always simulated, whatever
# provider the deployment uses. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/payments/court_price_never_online.sh
# Each case runs in a rolled-back transaction on courtbook_test. The control (N4, N5) applies 0110's rollback in a
# scratch copy and shows the defect it corrects (a $31 court-and-fee payment under 'whish', confirmed as collected).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
where=$($PSQL -At -d courtbook_test -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
P1=11111111-1111-1111-1111-111111111111
status=0
q() { # db, sql → output (errors folded into the output as "ERR <text>")
  printf '%s\n' "\\set VERBOSITY terse" "begin;" "$2" "rollback;" | $PSQL -d "$1" -X -q -At -v ON_ERROR_STOP=1 2>&1 | sed 's/^.*ERROR:  /ERR /'
}
check() { # name, got (lines joined by spaces), expected regex
  if echo "$2" | tr '\n' ' ' | sed 's/ *$//' | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi
}
# a real provider configured for the deployment (as production would have it), a fictional player, Batroun as a demo
# club in Model 1 ('simulated'), its first court, a 1-hour slot twelve days ahead (free in run.sh's fixtures) inside opening hours
setup="set local app.payment_provider = 'whish';
update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$P1';
update clubs set is_demo = true, payment_mode = 'simulated', service_fee_usd = 1 where slug = 'batroun';
select set_config('t.court', (select id::text from courts where name = 'Padel 2'), true);
select set_config('t.start', (((current_date + 12)::timestamp + time '15:00') at time zone 'Asia/Beirut')::text, true);"
as_p1="set local role authenticated; select set_config('request.jwt.claim.sub', '$P1', true);"
hold="select set_config('t.pay', (select payment_id::text from t_hold_slot((select id from clubs where slug = 'batroun'),
  current_setting('t.court')::uuid, current_setting('t.start')::timestamptz, current_setting('t.start')::timestamptz + interval '1 hour', null)), true);
reset role;"
# the control copy (N4, N5): 0110_down and 0110 itself (re)define the PUBLIC hold_slot with their own full body (no 0133
# door), and that body is what they change, so the control calls it directly; N1-N3 use the accepted-price path (WS9)
hold_ctl=$(echo "$hold" | sed 's/from t_hold_slot(/from hold_slot(/')
row="select provider || '|' || kind || '|' || (total_usd > fee_usd)::text || '|' || status || '|' || collected from payments where id = current_setting('t.pay')::uuid;"
confirm="set local role service_role; select confirm_payment(current_setting('t.pay')::uuid, 'gateway-tx-1', (select total_usd from payments where id = current_setting('t.pay')::uuid)); reset role;"

for D in courtbook_test; do
check "N1 with a real provider configured, a demo club's court-and-fee hold is a simulated payment" \
  "$(q $D "$setup $as_p1 $hold $row")" "simulated\|court_and_fee\|true\|pending\|false$"
check "N2 …and confirming it records simulated money only (collected = false)" \
  "$(q $D "$setup $as_p1 $hold $confirm $row")" "confirmed .*simulated\|court_and_fee\|true\|paid\|false$"
check "N3 Model 2 is unchanged: a fee-only payment at a real fee-online club takes the real provider" \
  "$(q $D "$setup alter table clubs disable trigger clubs_fee_online_needs_enforcement; update clubs set is_demo = false, payment_mode = 'fee_online' where slug = 'batroun'; alter table clubs enable trigger clubs_fee_online_needs_enforcement; $as_p1 $hold $row")" \
  "whish\|fee_only\|false\|pending\|false$"
done

# Control: 0110's rollback in a scratch copy brings the defect back; 0110 applied again corrects it.
S=courtbook_courtprice_ctl
$PSQL -q -d postgres -c "drop database if exists $S" -c "create database $S template courtbook_test" >/dev/null 2>&1 || { echo "could not make the scratch copy"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_courtprice_ctl" >/dev/null 2>&1' EXIT
$PSQL -d $S -q -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0110_down.sql >/dev/null 2>&1 || { echo "FAIL rollback did not apply"; status=1; }
check "N4 control: without 0110 the same hold is a court-price-plus-fee payment under 'whish', confirmed as collected money" \
  "$(q $S "$setup $as_p1 $hold_ctl $confirm $row")" "confirmed .*whish\|court_and_fee\|true\|paid\|true$"
$PSQL -d $S -q -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0110_m12_court_price_never_online.sql >/dev/null 2>&1 || { echo "FAIL 0110 did not re-apply"; status=1; }
check "N5 re-applied, 0110 corrects it again" "$(q $S "$setup $as_p1 $hold_ctl $row")" "simulated\|court_and_fee\|true\|pending\|false$"

[ $status = 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL"
exit $status
