#!/usr/bin/env bash
# WS5 (overnight 16 Dec): finding L-6, reproduced deterministically. LOCAL ONLY, on a scratch copy of club090.
# close_cash_session sets closed_at = now(), the START of its transaction. A payment that commits after that start but
# before the close takes its lock is (correctly) counted in the drawer's expected total, yet its recorded_at
# (clock_timestamp) is later than the drawer's closed_at. R3 (chaos, seed 390117) left one such entry (verifier V4).
#   D1  the entry is in the closed drawer and counted in expected (the money is right)
#   D2  its recorded_at is later than closed_at (the time order is wrong): the finding; PASS here means REPRODUCED
#   D3  after the close commits, a payment into that drawer is refused (nothing is written into a closed drawer)
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/drawer_close_time_ws5.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_drawer_time
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-club090}" >/dev/null 2>&1 || { echo "needs club090 (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$REC', false)" -c "$1" | sed -n 2p; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — $3"; fail=$((fail+1)); fi; }

S=$($PSQL -X -At -q -d $T -c "select id from cash_sessions where club_id = '$CED' and opened_by = '$REC' and closed_at is null")
[ -n "$S" ] || S=$(q "select open_cash_session('$CED', 0)::text")
echo "drawer $S"
# two walk-ins three days ahead, on the first court and hour (09:00-20:00 Beirut) the fixture left free
mk() { local k h b; for h in 09 10 11 12 13 14 15 16 17 18 19 20; do for k in $($PSQL -X -At -q -d $T -c "select id from courts where club_id = '$CED' and active order by sort"); do
  b=$(q "select booking_id::text from staff_book_req('$CED', '$k', ((((now() at time zone 'Asia/Beirut')::date + 3) + time '$h:00') at time zone 'Asia/Beirut'), ((((now() at time zone 'Asia/Beirut')::date + 3) + time '$h:00') at time zone 'Asia/Beirut') + interval '1 hour', 'zz drawer time', null, gen_random_uuid())" 2>/dev/null)
  [ -n "$b" ] && { echo "$b"; return; }; done; done; }
B1=$(mk 10:00); B2=$(mk 12:00)
seen() { $PSQL -X -At -q -d $T -c "select (select outstanding_cents from booking_money('$1')) || ', ' || (select count(*) from club_ledger where booking_id = '$1')"; }
pay() { local v; v=$(seen "$1"); q "select entry_id::text from record_reception_payment('$1', 500, 'cash', gen_random_uuid(), $v)" 2>&1; }
pay "$B1" >/dev/null

# the close's transaction starts first (now() is fixed there), the payment commits 1 s later, then the close runs
EXP_BEFORE=$($PSQL -X -At -q -d $T -c "select float_cents + coalesce((select sum(amount_cents) from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment','void')), 0) from cash_sessions s where id = '$S'")
( $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 <<SQL >/tmp/drawer_close_time.out 2>&1
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '$REC', true);
select pg_sleep(2);
select close_cash_session('$S', $((EXP_BEFORE + 500)), null);
commit;
SQL
) & CL=$!
sleep 1; E=$(pay "$B2"); wait $CL
ROW=$($PSQL -X -At -q -d $T -c "select l.session_id = '$S', s.expected_cents, s.counted_cents, (l.recorded_at > s.closed_at), round(extract(epoch from l.recorded_at - s.closed_at)::numeric, 2)
  from club_ledger l join cash_sessions s on s.id = l.session_id where l.id = '${E:-0}'")
IFS='|' read -r IN EXPC CNT LATER LAG <<<"$ROW"
ok "D1 the payment made while the close's transaction was open is in that drawer and counted (expected $EXPC = counted $CNT)" \
   "$([ "$IN" = t ] && [ "$EXPC" = "$CNT" ] && [ "$EXPC" = $((EXP_BEFORE + 500)) ] && echo yes)" "entry ${E:-none}, $ROW, $(cat /tmp/drawer_close_time.out | tail -2)"
ok "D2 L-6 reproduced: that entry's recorded_at is ${LAG}s after the drawer's closed_at" "$([ "$LATER" = t ] && echo yes)" "$ROW"
R=$(pay "$B2")
ok "D3 after the close, a payment into the closed drawer is refused (no open drawer)" "$(echo "$R" | grep -qE 'no_open_session|session_closed' && echo yes)" "$R"
echo "summary: $pass PASS, $fail FAIL"
[ $fail -eq 0 ] && echo "DRAWER CLOSE TIME (L-6 reproduction): PASS" || { echo "DRAWER CLOSE TIME (L-6 reproduction): FAIL"; exit 1; }
