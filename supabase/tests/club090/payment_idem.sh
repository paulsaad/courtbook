#!/usr/bin/env bash
# WS14 (11 Dec): reception payment idempotency and refusals, one request id at a time. Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/payment_idem.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_payidem
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^SET$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003; REC2=c9000000-0000-4000-8000-00000000a002
owing() { q "select string_agg(id::text, ' ') from (select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and b.status = 'confirmed'
          and m.outstanding_cents >= 300 and m.paid_cents = 0 and not m.paid_online and not exists (select 1 from club_ledger l where l.booking_id = b.id) order by b.start_at limit $1) x"; }
read B1 B2 B3 <<<"$(owing 3)"
owe() { q "select outstanding_cents from booking_money('$1')"; }
rev() { q "select count(*) from club_ledger where booking_id = '$1'"; }
pay() { as "${6:-$REC}" "select entry_id || ' ' || replayed from record_reception_payment('$1', $2, '$3', '$4', ${5:-$(owe $1)}, $(rev $1))"; }
as $REC "select open_cash_session('$CED', 0)" >/dev/null; as $REC2 "select open_cash_session('$CED', 0)" >/dev/null
R=$(q "select gen_random_uuid()"); O1=$(owe $B1)
FIRST=$(pay $B1 100 cash $R $O1); E=${FIRST% *}
chk "P1 a first payment records once" "${FIRST#* }" "false"
chk "P2 the same request again (lost answer, retry after restart) replays the same entry" "$(as $REC "select entry_id || ' ' || replayed from record_reception_payment('$B1', 100, 'cash', '$R', $O1, 0)")" "$E true"
chk "P3 the same request id with another method: request_conflict" "$(as $REC "select 1 from record_reception_payment('$B1', 100, 'card', '$R', $O1, 0)")" "ERR request_conflict"
chk "P4 ...with another amount: request_conflict" "$(as $REC "select 1 from record_reception_payment('$B1', 101, 'cash', '$R', $O1, 0)")" "ERR request_conflict"
chk "P5 ...for another booking: request_conflict" "$(as $REC "select 1 from record_reception_payment('$B2', 100, 'cash', '$R', $(owe $B2), 0)")" "ERR request_conflict"
chk "P6 ...sent by another staff member: request_conflict" "$(as $REC2 "select 1 from record_reception_payment('$B1', 100, 'cash', '$R', $O1, 0)")" "ERR request_conflict"
chk "P7 one ledger row for that request id, whatever was retried" "$(q "select count(*) from club_ledger where request_id = '$R'")" "1"
# a stale screen: the amount owed is the same as before, but the history changed (a payment and its void elsewhere)
O3=$(owe $B3); R3=$(q "select gen_random_uuid()"); P=$(pay $B3 200 cash $R3)
as $REC "select void_reception_payment(${P% *}, 'wrong booking', gen_random_uuid())" >/dev/null
chk "P8 after a payment and its void the amount owed is back where it was" "$(owe $B3)" "$O3"
chk "P9 ...yet a screen from before (same amount, older ledger revision) is refused: payment_changed_elsewhere" \
  "$(as $REC "select 1 from record_reception_payment('$B3', 200, 'cash', gen_random_uuid(), $O3, 0)")" "ERR payment_changed_elsewhere"
chk "P10 a fresh screen (current revision) records" "$(as $REC "select replayed from record_reception_payment('$B3', 200, 'cash', gen_random_uuid(), $O3, $(rev $B3))")" "f"
# a cancelled booking and a closed drawer
q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$B2'" >/dev/null
chk "P11 a booking the club cancelled owes nothing: a payment is refused (more_than_owed), nothing recorded" "$(as $REC "select 1 from record_reception_payment('$B2', 100, 'cash', gen_random_uuid(), $(owe $B2), $(rev $B2))") $(rev $B2)" "ERR more_than_owed 0"
SES=$(q "select id from cash_sessions where opened_by = '$REC' and closed_at is null")
EXP=$(q "select float_cents + coalesce((select sum(amount_cents) from club_ledger where session_id = '$SES' and method = 'cash' and kind in ('payment', 'void')), 0) from cash_sessions where id = '$SES'")
CL=$(as $REC "select close_cash_session('$SES', $EXP, 'end of shift') is not null")
chk "P11b the receptionist closes the drawer at the expected amount" "$CL $(q "select closed_at is not null from cash_sessions where id = '$SES'")" "t t"
read B4 <<<"$(owing 1)"
chk "P12 after the drawer is closed, a cash payment by that receptionist is refused (no open drawer)" "$(as $REC "select 1 from record_reception_payment('$B4', 100, 'cash', gen_random_uuid(), $(owe $B4), 0)")" "ERR no_open_session"
chk "P13 nothing was written to the closed drawer after it closed" "$(q "select count(*) from club_ledger l join cash_sessions s on s.id = l.session_id where s.id = '$SES' and l.recorded_at > s.closed_at")" "0"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "PAYMENT IDEMPOTENCY: PASS" || { echo "PAYMENT IDEMPOTENCY: FAIL"; exit 1; }
