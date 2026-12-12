#!/usr/bin/env bash
# WS3 (review of #435, round 2): ONE financial visibility rule (club_money_day_visible, 0141) on EVERY read of a club's
# internal money, for seven callers and five club days, on a scratch copy of club090 (build.sh). LOCAL ONLY.
#   callers: owner, manager, receptionist, platform admin (no membership), platform admin who manages ANOTHER club,
#            former member (was Cedars' manager, removed), ordinary player
#   days   : today (T), T−92 (the oldest day of a manager's 93), T−93 (the first day outside), T−400, T+5
#   reads  : club_overview money · club_money_day · club_period_report · club_period_totals · club_staff_close ·
#            club_staff_close_check · club_booking_ledger · club_customer_bookings (paid/owed hidden per row) ·
#            my_cash_session · the tables read directly (club_ledger, cash_sessions)
# The website's CSV and pages call these same functions (portal.mjs C0/C1 check the CSV route itself).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/money_visibility.sh
#   CONTROL=overview   club_overview without the window (the defect the review found) → the manager's T−93/T−400 FAIL
#   CONTROL=ledger     club_booking_ledger without the window                         → the ledger rows FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_moneyvis
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1; }
# the outcome of one read as <who>: ok, or the refusal's code (first word)
as() { local r; r=$($PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1)
  case "$r" in *ERROR:*) echo "$r" | sed 's/^.*ERROR:  //; s/[: ].*//';; *) echo "${r:-ok}";; esac; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
redef() { q "do \$\$ declare d text := pg_get_functiondef('$1'::regproc); begin if position(\$x\$$2\$x\$ in d) = 0 then raise exception 'control text not found'; end if; execute replace(d, \$x\$$2\$x\$, \$x\$$3\$x\$); end \$\$"; }
case "${CONTROL:-}" in
  overview) redef club_overview "if v_rank >= 2 and not club_money_day_visible(p_club, v_day) then" "if false then" ;;
  ledger)   redef club_booking_ledger "if not club_money_day_visible(c," "if false and not club_money_day_visible(c," ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
ADM=c9000000-0000-4000-8000-00000000a005; PLY=c9000000-0000-4000-8000-00000000a006
ADMX=c9000000-0000-4000-8000-00000000a0e1; FORM=c9000000-0000-4000-8000-00000000a0e2
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
q "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null
q "insert into auth.users (id, email) values ('$ADMX', 'admin-tri@club090.test'), ('$FORM', 'former@club090.test')" >/dev/null
q "update profiles set roles = '{player,admin}', name = 'Admin Tripoli' where id = '$ADMX'; update profiles set name = 'Former Manager' where id = '$FORM'" >/dev/null
q "insert into club_staff (club_id, profile_id, role) values ('$TRI', '$ADMX', 'manager'), ('$CED', '$FORM', 'manager')" >/dev/null
q "delete from club_staff where club_id = '$CED' and profile_id = '$FORM'" >/dev/null       # the former member: removed
TD=$(q "select (now() at time zone 'Asia/Beirut')::date")
# one booking for the player on each club day, each with a cash payment recorded that day (server work: fixtures)
SRCB=$(q "select b.id from bookings b where b.club_id = '$CED' and b.status = 'confirmed' and b.player_id is not null and b.price_usd is not null limit 1")
K=$(q "select id from courts where club_id = '$CED' and active order by sort limit 1")
COLS=$(q "select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and is_generated = 'NEVER'")
declare -A BK
for off in 0 -92 -93 -400 5; do
  BK[$off]=$(q "set session_replication_role = replica;
    insert into bookings ($COLS) select $COLS from (select (jsonb_populate_record(null::bookings, to_jsonb(b) - 'period' || jsonb_build_object('id', gen_random_uuid(), 'court_id', '$K', 'player_id', '$PLY',
      'start_at', ((date '$TD' + $off) + time '06:00') at time zone 'Asia/Beirut', 'end_at', ((date '$TD' + $off) + time '07:00') at time zone 'Asia/Beirut',
      'created_at', ((date '$TD' + least($off, 0) - 1) + time '12:00') at time zone 'Asia/Beirut', 'status', 'confirmed', 'cancelled_at', null))).*
      from bookings b where b.id = '$SRCB') x returning id")
  q "set session_replication_role = replica; insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, request_id)
     values ('$CED', '${BK[$off]}', 'payment', 'cash', 500, '$REC', ((date '$TD' + least($off, 0)) + time '07:30') at time zone 'Asia/Beirut', gen_random_uuid())" >/dev/null
done
[ ${#BK[-93]} = 36 ] || { echo "SETUP: booking insert answered [${BK[-93]}]"; exit 2; }
WHO=(owner:$OWN manager:$MAN receptionist:$REC admin:$ADM admin_elsewhere:$ADMX former:$FORM player:$PLY)
day() { echo "(date '$TD' + $1)"; }

echo "== each read, each caller, each club day (ok = the money is shown; otherwise the refusal)"
# expected per caller for the days:          T      T-92   T-93                  T-400                 T+5
declare -A EXP
EXP[overview,owner]="recorded recorded recorded recorded recorded"
EXP[overview,manager]="recorded recorded outside_money_window outside_money_window recorded"
EXP[overview,receptionist]="not_permitted not_permitted not_permitted not_permitted not_permitted"
EXP[overview,admin]="not_permitted not_permitted not_permitted not_permitted not_permitted"           # operational overview only
EXP[overview,admin_elsewhere]="not_permitted not_permitted not_permitted not_permitted not_permitted"
EXP[overview,former]="forbidden forbidden forbidden forbidden forbidden"
EXP[overview,player]="forbidden forbidden forbidden forbidden forbidden"
for r in money_day report totals ledger customer; do
  EXP[$r,owner]="ok ok ok ok ok"; EXP[$r,manager]="ok ok outside_money_window outside_money_window ok"
  for w in admin admin_elsewhere former player; do EXP[$r,$w]="forbidden forbidden forbidden forbidden forbidden"; done
done
EXP[money_day,receptionist]="ok ok outside_money_window outside_money_window ok"
EXP[ledger,receptionist]="ok ok outside_money_window outside_money_window ok"
EXP[customer,receptionist]="ok ok outside_money_window outside_money_window ok"
EXP[report,receptionist]="forbidden forbidden forbidden forbidden forbidden"; EXP[totals,receptionist]="${EXP[report,receptionist]}"
for w in admin admin_elsewhere former player; do EXP[ledger,$w]="not_found not_found not_found not_found not_found"; done
EXP[close,owner]="ok ok ok ok bad_range"; EXP[close,manager]="ok ok outside_money_window outside_money_window bad_range"
EXP[close,receptionist]="ok forbidden forbidden forbidden forbidden"
EXP[check,owner]="ok ok ok ok bad_range"; EXP[check,manager]="ok ok outside_money_window outside_money_window bad_range"
for w in receptionist admin admin_elsewhere former player; do EXP[close,$w]="forbidden forbidden forbidden forbidden forbidden"; EXP[check,$w]="forbidden forbidden forbidden forbidden forbidden"; done
EXP[close,receptionist]="ok forbidden forbidden forbidden bad_range"   # the future: bad_range for everyone
read1() {  # <read> <sub> <offset>
  local d; d=$(day "$3")
  case "$1" in
    overview) local s; s=$(as "$2" "select club_overview('$CED', $d)->'money'->>'state'"); echo "$s";;
    money_day) as "$2" "select count(*) from club_money_day('$CED', $d) where booking_id = '${BK[$3]}' and paid_cents = 500" | sed 's/^1$/ok/';;
    report) as "$2" "select count(*) from club_period_report('$CED', $d, $d)" | sed 's/^1$/ok/';;
    totals) as "$2" "select count(*) from club_period_totals('$CED', $d, $d)" | sed 's/^1$/ok/';;
    close) as "$2" "select count(*) >= 0 from club_staff_close('$CED', $d)" | sed 's/^t$/ok/';;
    check) as "$2" "select club_staff_close_check('$CED', $d) is not null" | sed 's/^t$/ok/';;
    ledger) as "$2" "select count(*) from club_booking_ledger('${BK[$3]}') where amount_cents = 500" | sed 's/^1$/ok/';;
    customer) as "$2" "select case when money_hidden then 'outside_money_window' when paid_cents = 500 then 'ok' else 'wrong:' || coalesce(paid_cents::text, 'null') end
                        from club_customer_bookings('$CED', 'player:$PLY', 100) where booking_id = '${BK[$3]}'";;
  esac; }
for rd in overview money_day report totals close check ledger customer; do
  for w in "${WHO[@]}"; do name=${w%%:*}; sub=${w#*:}; got=""
    for off in 0 -92 -93 -400 5; do got="$got $(read1 $rd $sub $off)"; done
    chk "$rd as $name (T, T−92, T−93, T−400, T+5)" "${got# }" "${EXP[$rd,$name]}"
  done
done

echo "== the rest of the internal money: one answer per caller"
chk "my_cash_session: members only (owner, manager, receptionist read their own; the four others forbidden)" \
  "$(for w in "${WHO[@]}"; do as "${w#*:}" "select count(*) >= 0 from my_cash_session('$CED')" | sed 's/^t$/ok/'; done | tr '\n' ' ' | sed 's/ $//')" \
  "ok ok ok forbidden forbidden forbidden forbidden"
chk "the desk ledger and drawers read directly: no grant for anyone signed in" \
  "$(as $OWN "select count(*) from club_ledger") $(as $ADM "select count(*) from cash_sessions") $(as $MAN "select count(*) from club_ledger")" "permission permission permission"
chk "customer money hidden per row, never the visit: the manager still sees the T−400 visit and its attendance" \
  "$(as $MAN "select count(*) || ' ' || bool_and(paid_cents is null and outstanding_cents is null and refund_due_cents is null and price_cents is not null) from club_customer_bookings('$CED', 'player:$PLY', 100) where booking_id = '${BK[-400]}'")" "1 true"
chk "the window is the club's days and never wider than 93, whatever the setting says (set to 400: T−93 still outside)" \
  "$(q "insert into app_settings (key, value) values ('club090.manager_money_days', '400') on conflict (key) do update set value = excluded.value returning 1") $(read1 money_day $MAN -93) $(q "delete from app_settings where key = 'club090.manager_money_days' returning 1")" \
  "1 outside_money_window 1"
chk "with the setting at 2 (narrower): the manager's T−2 is outside, T−1 shown" \
  "$(q "insert into app_settings (key, value) values ('club090.manager_money_days', '2') on conflict (key) do update set value = excluded.value returning 1") $(as $MAN "select count(*) >= 0 from club_money_day('$CED', $(day -2))") $(as $MAN "select count(*) >= 0 from club_money_day('$CED', $(day -1))" | sed 's/^t$/ok/') $(q "delete from app_settings where key = 'club090.manager_money_days' returning 1")" \
  "1 outside_money_window ok 1"
chk "the owner's older history comes in periods of up to 93 days (report: 93 yes, 94 bad_range)" \
  "$(as $OWN "select count(*) from club_period_report('$CED', $(day -492), $(day -400))") $(as $OWN "select count(*) from club_period_report('$CED', $(day -493), $(day -400))")" "93 bad_range"
chk "every money read on the list asks the one rule (club_money_day_visible appears in each definition)" \
  "$(q "select string_agg(p.proname, ',' order by p.proname) from pg_proc p where p.proname in ('club_overview','club_money_day','club_period_report','club_staff_close','club_customer_bookings','club_booking_ledger') and pg_get_functiondef(p.oid) not like '%club_money_day_visible%'")" ""

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "MONEY VISIBILITY: PASS" || echo "MONEY VISIBILITY: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
