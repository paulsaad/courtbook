#!/usr/bin/env bash
# WS4 (review of #435, round 2): the reception workflow across its operations, with two receptionists and a manager at
# the same desk, on a scratch copy of club090 (build.sh). Every race is deterministic: the second call is PROVEN waiting
# on a lock before the first commits (supabase/tests/lib/lockstep.mjs). LOCAL ONLY. Complements desk.sh, contention.sh,
# money_races.sh, payment_idem.sh, shorten.sh, reschedule.sh, late_arrival.sh and staff_close.sh (each operation alone);
# this file proves the operations AGAINST EACH OTHER and the day's reconciliation across two drawers.
#   RX1 two receptionists pay the same booking at once (same screen state)      RX2 a club cancellation vs a payment
#   RX3 a shortening vs a payment (the price moves)                              RX4 a no-show vs an arrival
#   RX5 a move into a time another receptionist is booking                       RX6 lost responses: retried requests
#   RX7 attribution and the day's reconciliation: two drawers, voids, an owner refund, closes, staff close = report
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/reception.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_reception
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-60; }
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
J() { python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); f=lambda r: str(r.get("value")) if r["ok"] else "ERR " + r["error"].split(":")[0].split(" ")[0]; print(d["waited"], f(d["a"]), f(d["b"]))'; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
REC2=c9000000-0000-4000-8000-00000000a0d2
q "insert into auth.users (id, email) values ('$REC2', 'reception2@club090.test')" >/dev/null
q "update profiles set name = 'Second Receptionist' where id = '$REC2'; insert into club_staff (club_id, profile_id, role) values ('$CED', '$REC2', 'receptionist')" >/dev/null
SQ=$(q "select id from courts where club_id = '$CED' and name ilike 'squash%' limit 1")
DAY() { echo "(((now() at time zone 'Asia/Beirut')::date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
walkin() {  # <receptionist> <days ahead> <HH:MM start> <minutes> <name>: a walk-in on Squash, its id
  as "$1" "select booking_id from staff_book_req('$CED', '$SQ', $(DAY $2 "$3"), $(DAY $2 "$3") + interval '$4 minutes', '$5', '+44 7700 900911', gen_random_uuid())"; }
seen() { q "select outstanding_cents || ',' || (select count(*) from club_ledger where booking_id = '$1') from booking_money('$1')"; }
pay() {  # <who> <booking> <cents> <method> [request]: as the desk does it, with what the screen showed
  local s; s=$(seen "$2"); echo "select outstanding_cents from record_reception_payment('$2', $3, '$4', '${5:-$(q "select gen_random_uuid()")}', ${s%,*}, ${s#*,})"; }
# the receptionists' drawers, open for the day
as $REC "select open_cash_session('$CED', 5000)" >/dev/null; as $REC2 "select open_cash_session('$CED', 3000)" >/dev/null

echo "== RX1 two receptionists pay the same booking at once, from the same screen"
B1=$(walkin $REC 31 10:00 60 "Rx One"); DUE1=$(q "select due_cents from booking_money('$B1')")
chk "RX1 the second waits for the first; one payment recorded; the second is told the booking changed (nothing recorded twice)" \
  "$(LS $REC "$(pay $REC $B1 $DUE1 cash)" $REC2 "$(pay $REC2 $B1 $DUE1 card)" | J) $(q "select count(*) from club_ledger where booking_id = '$B1'") $(q "select outstanding_cents from booking_money('$B1')")" \
  "True 0 ERR payment_changed_elsewhere 1 0"

echo "== RX2 a club cancellation and a payment"
B2=$(walkin $REC 31 12:00 60 "Rx Two"); DUE2=$(q "select due_cents from booking_money('$B2')")
R=$(LS $REC "$(pay $REC $B2 $DUE2 cash)" $MAN "select club_cancel_booking('$B2', true) is not null" | J)
chk "RX2a payment first, the manager's club cancellation waits, then cancels: paid in full, cancelled by the club, everything owed back (nothing owed)" \
  "$R $(q "select status || ' ' || cancelled_cause from bookings where id = '$B2'") $(q "select paid_cents || ' ' || outstanding_cents || ' ' || refund_due_cents from booking_money('$B2')")" \
  "True 0 True cancelled club $DUE2 0 $DUE2"
B2b=$(walkin $REC 31 13:00 60 "Rx Two b"); DUE2b=$(q "select due_cents from booking_money('$B2b')")
R=$(LS $MAN "select club_cancel_booking('$B2b', true) is not null" $REC "$(pay $REC $B2b $DUE2b cash)" | J)
chk "RX2b the cancellation first, the payment meanwhile: it waits, then is refused (the booking changed); nothing recorded" \
  "$(echo "$R" | awk '{print $1, $2}') $(echo "$R" | grep -oE 'ERR (payment_changed_elsewhere|not_payable|booking_not_open|nothing_owed)' | wc -l) $(q "select count(*) from club_ledger where booking_id = '$B2b'")" "True True 1 0"

echo "== RX3 a shortening and a payment (the price moves)"
B3=$(walkin $REC 32 10:00 120 "Rx Three"); DUE3=$(q "select due_cents from booking_money('$B3')"); P3=$(q "select price_usd from bookings where id = '$B3'")
SH="select (shorten_booking('$B3', $(DAY 32 10:00), $(DAY 32 10:00) + interval '60 minutes', round($P3 / 2, 2), $(DAY 32 10:00), $(DAY 32 10:00) + interval '120 minutes', gen_random_uuid()))::jsonb ? 'booking_id'"
R=$(LS $REC "$(pay $REC $B3 $DUE3 cash)" $MAN "$SH" | J)
chk "RX3a payment of the full price first, the shortening waits, then is refused: the money collected exceeds the new price (D-SH1: never an automatic refund); booking and money unchanged" \
  "$(echo "$R" | awk '{print $1, $2}') $(echo "$R" | grep -oE 'ERR [a-z_]+' | head -1) $(q "select paid_cents || ' ' || outstanding_cents || ' ' || refund_due_cents from booking_money('$B3')") $(q "select extract(epoch from end_at - start_at)::int / 60 from bookings where id = '$B3'")" \
  "True 0 ERR collected_exceeds_new_price $DUE3 0 0 120"
B3b=$(walkin $REC 32 13:00 120 "Rx Three b"); DUE3b=$(q "select due_cents from booking_money('$B3b')"); P3b=$(q "select price_usd from bookings where id = '$B3b'")
STALE=$(pay $REC $B3b $DUE3b cash)
SHb="select (shorten_booking('$B3b', $(DAY 32 13:00), $(DAY 32 13:00) + interval '60 minutes', round($P3b / 2, 2), $(DAY 32 13:00), $(DAY 32 13:00) + interval '120 minutes', gen_random_uuid()))::jsonb ? 'booking_id'"
R=$(LS $MAN "$SHb" $REC "$STALE" | J)
chk "RX3b the shortening first, a payment of the OLD full price meanwhile: it waits, then is refused; the screen re-reads and pays the new price" \
  "$(echo "$R" | awk '{print $1}') $(echo "$R" | grep -oE 'ERR [a-z_]+' | head -1) $(as $REC "$(pay $REC $B3b $((DUE3b / 2)) cash)") $(q "select outstanding_cents from booking_money('$B3b')")" \
  "True ERR payment_changed_elsewhere 0 0"

echo "== RX4 a no-show and an arrival at once"
# deterministic at any hour: Cedars is put in a zone where it is mid-afternoon now (as late_arrival.sh), restored after
Z=$(q "select 'Etc/GMT' || case when o >= 0 then '-' || o else '+' || (-o) end from (select (14 - extract(hour from now() at time zone 'UTC')::int + 36) % 24 - 12 as o) x")
q "update clubs set timezone = '$Z' where id = '$CED'" >/dev/null
# 12 Dec: a Cedars court free of bookings AND blocks for this hour (the fixture's blocks made the Squash court busy at
# some hours of the day: the insert failed with slot_blocked, an hour-of-day dependence of the test, not of the code)
K4=$(q "select k.id from courts k where k.club_id = '$CED' and k.active
          and not exists (select 1 from bookings b where b.court_id = k.id and b.status in ('confirmed', 'pending') and tstzrange(b.start_at, b.end_at) && tstzrange(date_trunc('hour', now()) - interval '30 minutes', date_trunc('hour', now()) + interval '30 minutes'))
          and not exists (select 1 from blocks x where x.court_id = k.id and tstzrange(x.start_at, x.end_at) && tstzrange(date_trunc('hour', now()) - interval '30 minutes', date_trunc('hour', now()) + interval '30 minutes'))
        order by (k.id = '$SQ') desc, k.sort limit 1")
B4=$(q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, guest_phone, created_by, price_usd, cancel_cutoff_hours)
        values ('$CED', '$K4', date_trunc('hour', now()) - interval '30 minutes', date_trunc('hour', now()) + interval '30 minutes', 'confirmed', 'staff', 'Rx Four', '+44 7700 900914', '$REC', 30, 6) returning id")
R=$(LS $REC "select mark_arrived('$B4') is not null" $REC2 "select mark_no_show('$B4') is not null" | J)
chk "RX4 an arrival first, a no-show meanwhile: the no-show waits, then is refused (one outcome); the booking shows arrived" \
  "$(echo "$R" | awk '{print $1, $2}') $(echo "$R" | grep -c 'ERR') $(q "select (arrived_at is not null) || ' ' || status from bookings where id = '$B4'")" "True True 1 true confirmed"
q "update clubs set timezone = 'Asia/Beirut' where id = '$CED'" >/dev/null

echo "== RX5 a move into a time another receptionist is booking"
B5=$(walkin $REC 33 10:00 60 "Rx Five")
MP=$(q "select (move_price_plan(b, '$SQ', $(DAY 33 12:00), $(DAY 33 13:00))).new_price from bookings b where b.id = '$B5'")
MV="select (move_booking_priced('$B5', '$SQ', $(DAY 33 12:00), $(DAY 33 13:00), $MP, '$SQ', $(DAY 33 10:00), $(DAY 33 11:00))) is not null"
R=$(LS $REC2 "select booking_id from staff_book_req('$CED', '$SQ', $(DAY 33 12:00), $(DAY 33 13:00), 'Rx Five b', null, gen_random_uuid())" $REC "$MV" | J)
chk "RX5 the walk-in first; the move into the same time waits, then is refused; one booking at that time; the moved booking unchanged" \
  "$(echo "$R" | awk '{print $1}') $(echo "$R" | grep -c 'ERR') $(q "select count(*) from bookings where court_id = '$SQ' and status = 'confirmed' and period && tstzrange($(DAY 33 12:00), $(DAY 33 13:00))") $(q "select to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B5'")" \
  "True 1 1 10:00"

echo "== RX6 lost responses: the same requests retried after they committed"
RQ=$(q "select gen_random_uuid()")
A=$(as $REC "select booking_id from staff_book_req('$CED', '$SQ', $(DAY 34 10:00), $(DAY 34 11:00), 'Rx Six', null, '$RQ')")
chk "RX6a a walk-in retried with its request id: the same booking, replayed, one row" \
  "$(as $REC "select booking_id || ' ' || replayed from staff_book_req('$CED', '$SQ', $(DAY 34 10:00), $(DAY 34 11:00), 'Rx Six', null, '$RQ')") $(q "select count(*) from bookings where guest_name = 'Rx Six'")" "$A true 1"
PQ=$(q "select gen_random_uuid()"); DUE6=$(q "select due_cents from booking_money('$A')"); S6=$(seen $A)
as $REC "select 1 from record_reception_payment('$A', $DUE6, 'cash', '$PQ', ${S6%,*}, ${S6#*,})" >/dev/null
chk "RX6b a payment retried with its request id (the response was lost): replayed, one ledger row, nothing owed" \
  "$(as $REC "select replayed from record_reception_payment('$A', $DUE6, 'cash', '$PQ', ${S6%,*}, ${S6#*,})") $(q "select count(*) from club_ledger where booking_id = '$A'") $(q "select outstanding_cents from booking_money('$A')")" "t 1 0"
chk "RX6c the same payment request id from the other receptionist, or for another amount: request_conflict, nothing recorded" \
  "$(as $REC2 "select 1 from record_reception_payment('$A', $DUE6, 'cash', '$PQ', 0, 1)" | cut -c1-20) $(as $REC "select 1 from record_reception_payment('$A', 100, 'cash', '$PQ', 0, 1)" | cut -c1-20) $(q "select count(*) from club_ledger where booking_id = '$A'")" \
  "ERR request_conflict ERR request_conflict 1"

echo "== RX7 attribution and the day's reconciliation (two drawers)"
B7=$(walkin $REC 35 10:00 60 "Rx Seven"); B7b=$(walkin $REC2 35 12:00 60 "Rx Seven b")
as $REC "$(pay $REC $B7 1000 cash)" >/dev/null; as $REC2 "$(pay $REC2 $B7b 1500 card)" >/dev/null; as $REC2 "$(pay $REC2 $B7b 500 cash)" >/dev/null
E7=$(q "select max(id) from club_ledger where booking_id = '$B7' and kind = 'payment'")
as $REC "select void_reception_payment($E7, 'wrong booking', gen_random_uuid())" >/dev/null
chk "RX7a each entry carries the person who recorded it and their own drawer; a void reverses its own entry, by its recorder" \
  "$(q "select string_agg(kind || ':' || method || ':' || amount_cents || ':' || (recorded_by = case when booking_id = '$B7' then '$REC'::uuid else '$REC2'::uuid end) || ':' || (session_id = (select id from cash_sessions where opened_by = recorded_by and club_id = '$CED' and closed_at is null)), ' ' order by id) from club_ledger where booking_id in ('$B7', '$B7b')")" \
  "payment:cash:1000:true:true payment:card:1500:true:true payment:cash:500:true:true void:cash:-1000:true:true"
chk "RX7b another receptionist cannot void someone else's entry; a void of a void is refused" \
  "$(as $REC2 "select void_reception_payment($E7, 'x', gen_random_uuid())" | cut -c1-18) $(as $REC "select void_reception_payment($(q "select max(id) from club_ledger where booking_id = '$B7'"), 'x', gen_random_uuid())" | grep -oE '^ERR [a-z_]+')" \
  "ERR not_your_entry ERR not_found"
TD="(now() at time zone 'Asia/Beirut')::date"
EXP() { q "select s.float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0) from cash_sessions s where s.club_id = '$CED' and s.opened_by = '$1' and s.closed_at is null"; }
X1=$(EXP $REC); X2=$(EXP $REC2)
S1=$(q "select id from cash_sessions where club_id = '$CED' and opened_by = '$REC' and closed_at is null"); S2=$(q "select id from cash_sessions where club_id = '$CED' and opened_by = '$REC2' and closed_at is null")
chk "RX7c each receptionist closes their own drawer blind (counted = what it should hold): no difference; the other's drawer is refused to them" \
  "$(as $REC2 "select close_cash_session('$S1', $X1, 'x')" | cut -c1-14) $(as $REC "select (close_cash_session('$S1', $X1, 'end of day'))::text is not null") $(as $REC2 "select (close_cash_session('$S2', $X2 + 100, 'one dollar over'))::text is not null") $(q "select string_agg((counted_cents - expected_cents)::text, ' ' order by opened_at) from cash_sessions where id in ('$S1', '$S2')")" \
  "ERR not_found t t 0 100"
chk "RX7d the day reconciles: every person's close adds up to the club's report (cash, card, refunds, waivers, adjustments)" \
  "$(as $OWN "select club_staff_close_check('$CED', $TD)->>'reconciled'")" "true"
chk "RX7e the report's cash for the day equals the drawers' net cash recorded today (payments − voids − cash refunds)" \
  "$(as $OWN "select cash_received_cents from club_period_report('$CED', $TD, $TD)") " "$(q "select coalesce(sum(case when kind = 'refund' then -amount_cents else amount_cents end), 0) from club_ledger where club_id = '$CED' and method = 'cash' and kind in ('payment', 'void') and recorded_at >= $TD::timestamp at time zone 'Asia/Beirut' and recorded_at < ($TD + 1)::timestamp at time zone 'Asia/Beirut'") "
chk "RX7f after the close, a void of a payment in that closed drawer is refused (session_closed_ask_owner: an owner correction), and nothing moves" \
  "$(as $REC2 "select void_reception_payment($(q "select max(id) from club_ledger where booking_id = '$B7b' and kind = 'payment'"), 'late', gen_random_uuid())" | grep -oE '^ERR [a-z_]+') $(q "select count(*) from club_ledger where booking_id = '$B7b'")" "ERR session_closed_ask_owner 2"

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "RECEPTION: PASS" || echo "RECEPTION: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
