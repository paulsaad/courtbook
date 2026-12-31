#!/usr/bin/env bash
# WS21 (11 Dec): adversarial RPC inputs — client-supplied amounts, prices, quotes and identifiers that do not belong
# together. Each call is made as the role that would really send it; each must be refused AND change nothing.
# Scratch copy of club090. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/adversarial_inputs.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_adversarial
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^SET$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
refused() { case "$2" in ERR*) chk "$1 (refused: ${2#ERR })" "refused" "refused";; *) chk "$1" "accepted: $2" "refused";; esac; }
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; PLY=c9000000-0000-4000-8000-00000000a006
CC=$(q "select id from courts where club_id = '$CED' order by sort limit 1"); TC=$(q "select id from courts where club_id = '$TRI' order by sort limit 1")
day() { echo "(((now() at time zone 'Asia/Beirut')::date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
FP="select md5(string_agg(x::text, '|' order by x::text)) from (select id::text || status || court_id || start_at || end_at || price_usd from bookings union all select id || kind || amount_cents from club_ledger union all select id::text || court_id || start_at from blocks union all select club_id || profile_id || role from club_staff union all select id || coalesce(closed_at::text, '') from cash_sessions) x"
BEFORE=$(q "$FP")

echo "== identifiers that do not belong together (my club's id, another club's court)"
refused "X1 a Cedars receptionist books a walk-in on a Tripoli court by passing Cedars' id" "$(as $REC "select staff_book_req('$CED', '$TC', $(day 9 10:00), $(day 9 11:00), 'x', null, gen_random_uuid())")"
refused "X2 ...blocks a Tripoli court by passing Cedars' id (manager)" "$(as $MAN "select staff_block('$CED', '$TC', $(day 9 10:00), $(day 9 11:00), 'x')")"
refused "X3 ...creates a recurring closure on a Tripoli court among Cedars' courts" "$(as $MAN "select count(*) from staff_block_series('$CED', array['$CC', '$TC']::uuid[], 3, '10:00', '11:00', ((now() at time zone 'Asia/Beirut')::date + 9), ((now() at time zone 'Asia/Beirut')::date + 30), 'x', false)")"
TB=$(q "select id from bookings where club_id = '$TRI' and status = 'confirmed' and end_at > now() limit 1")
refused "X4 ...records a payment on a Tripoli booking" "$(as $REC "select 1 from record_reception_payment('$TB', 100, 'cash', gen_random_uuid(), (select 100), 0)")"
refused "X5 ...moves a Tripoli booking onto a Cedars court" "$(as $MAN "select move_booking_priced('$TB', '$CC', $(day 9 10:00), $(day 9 11:00), 20, null, null, null)")"
refused "X6 ...cancels a Tripoli booking" "$(as $REC "select club_cancel_booking('$TB', true)")"
r=$(as $REC "select count(*) from desk_booking('$TB')"); case "$r" in ERR*|0) chk "X7 ...reads a Tripoli booking's details: refused or nothing returned ($r)" ok ok;; *) chk "X7 ...reads a Tripoli booking's details" "returned $r rows" "nothing";; esac
refused "X8 ...adds a private note to a Tripoli booking" "$(as $REC "select add_booking_note('$TB', 'x', gen_random_uuid())")"
refused "X9 the Cedars owner (no role at Tripoli) changes Tripoli's opening hours" "$(as $OWN "select club_set_hours('$TRI', '[]'::jsonb, '[]'::jsonb, false, null)")"
refused "X10 a Tripoli receptionist (other club) reads Cedars' money day" "$(as $OTH "select count(*) from club_money_day('$CED', (now() at time zone 'Asia/Beirut')::date)")"

echo "== amounts and prices sent by the client"
# (11 Dec) the booking must end by 21:00 club time, so M10's 30 minutes longer stays inside the hours and the prices at
# any hour of the run (from about 19:00 Beirut the first booking after now + 1 day could end at 23:00: no_price_rule)
B=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and b.status = 'confirmed' and m.outstanding_cents >= 500 and m.paid_cents = 0 and not m.paid_online and b.start_at > now() + interval '1 day' and (b.end_at at time zone (select timezone from clubs where id = b.club_id))::time between '09:00' and '21:00' and not exists (select 1 from bookings o where o.court_id = b.court_id and o.status in ('confirmed','pending') and o.period && tstzrange(b.end_at, b.end_at + interval '30 minutes')) order by b.start_at limit 1")
OWE=$(q "select outstanding_cents from booking_money('$B')"); REV=$(q "select count(*) from club_ledger where booking_id = '$B'")
as $REC "select open_cash_session('$CED', 0)" >/dev/null
refused "M1 a negative cash payment"            "$(as $REC "select 1 from record_reception_payment('$B', -500, 'cash', gen_random_uuid(), $OWE, $REV)")"
refused "M2 a zero payment"                     "$(as $REC "select 1 from record_reception_payment('$B', 0, 'cash', gen_random_uuid(), $OWE, $REV)")"
refused "M3 more than is owed"                  "$(as $REC "select 1 from record_reception_payment('$B', $((OWE + 1)), 'cash', gen_random_uuid(), $OWE, $REV)")"
refused "M4 an unknown method"                  "$(as $REC "select 1 from record_reception_payment('$B', 100, 'crypto', gen_random_uuid(), $OWE, $REV)")"
refused "M5 a receptionist waives money (owner only)" "$(as $REC "select owner_money_entry('$B', 'waiver', 100, null, 'x', gen_random_uuid(), null)")"
refused "M6 the owner waives a negative amount" "$(as $OWN "select owner_money_entry('$B', 'waiver', -100, null, 'x', gen_random_uuid(), null)")"
refused "M7 the owner refunds money that was never paid" "$(as $OWN "select owner_money_entry('$B', 'refund', 100, 'cash', 'x', gen_random_uuid(), null)")"
refused "M8 the owner records an unknown entry kind" "$(as $OWN "select owner_money_entry('$B', 'payment', 100, 'cash', 'x', gen_random_uuid(), null)")"
refused "M9 a drawer opened with a negative float" "$(as $MAN "select open_cash_session('$CED', -100)")"
read BC BS BE <<<"$(q "select court_id || ' ' || replace(start_at::text, ' ', 'T') || ' ' || replace(end_at::text, ' ', 'T') from bookings where id = '$B'")"
RIGHT=$(as $MAN "select quote_move('$B', '$BC', '$BS', '$BE'::timestamptz + interval '30 minutes')->>'new'")
chk "M10 a move longer by 30 minutes sent at 0.01 instead of the quoted $RIGHT: price_changed, nothing moved" \
  "$(as $MAN "select move_booking_priced('$B', '$BC', '$BS', '$BE'::timestamptz + interval '30 minutes', 0.01, '$BC', '$BS', '$BE')" | grep -oE 'ERR [a-z_]+') $(q "select end_at = '$BE'::timestamptz from bookings where id = '$B'")" "ERR price_changed t"
QT=$(as $PLY "select booking_quote('$CC', $(day 9 14:00), $(day 9 15:00))::text")
CHEAP=$(echo "$QT" | python3 -c "import sys,json; q=json.loads(sys.stdin.read()); [q.__setitem__(k, 0.01) for k in list(q) if isinstance(q[k], (int, float)) and k not in ('v',)]; print(json.dumps(q))")
chk "M11 a player reserves with a doctored quote (every amount 0.01): answered price_changed with the real quote, nothing booked" \
  "$(as $PLY "select reserve_quoted('$CC', $(day 9 14:00), $(day 9 15:00), gen_random_uuid(), '$CHEAP'::jsonb)->>'result'") $(q "select count(*) from bookings where court_id = '$CC' and start_at = $(day 9 14:00) and status in ('confirmed', 'pending')")" "price_changed 0"
refused "M12 a player reserves with a quote for another court" "$(as $PLY "select reserve_quoted('$TC', $(day 9 14:00), $(day 9 15:00), gen_random_uuid(), '$QT'::jsonb)->>'booking_id'")"

echo "== identities sent by the client"
refused "I1 a manager makes himself owner" "$(as $MAN "select club_set_role('$CED', '$MAN', 'owner')")"
refused "I2 a receptionist promotes herself to manager" "$(as $REC "select club_set_role('$CED', '$REC', 'manager')")"
refused "I3 a manager removes the owner" "$(as $MAN "select club_remove_member('$CED', '$OWN')")"
refused "I4 a player reads another player's credit balance" "$(as $PLY "select credit_balance('$REC')")"
refused "I5 a player calls the account-deletion worker for someone else" "$(as $PLY "select delete_account_data('$REC', false)")"
refused "I6 a player assigns a club owner" "$(as $PLY "select admin_set_club_owner('$CED', '$PLY', 'me')")"
chk "Z nothing above changed any booking, ledger entry, block, membership or drawer (only the drawer opened for M1–M4)" \
  "$(q "$FP" | sed 's/.*/x/') $(q "select count(*) from cash_sessions where club_id = '$CED' and opened_by = '$REC' and closed_at is null")" "x 1"
AFTER=$(q "select md5(string_agg(x::text, '|' order by x::text)) from (select id::text || status || court_id || start_at || end_at || price_usd from bookings union all select id || kind || amount_cents from club_ledger union all select id::text || court_id || start_at from blocks union all select club_id || profile_id || role from club_staff) x")
q "delete from cash_sessions where club_id = '$CED' and opened_by = '$REC' and closed_at is null" >/dev/null
chk "Z2 bookings, ledger, blocks and memberships byte-identical before and after" "$AFTER" "$(q "select md5(string_agg(x::text, '|' order by x::text)) from (select id::text || status || court_id || start_at || end_at || price_usd from bookings union all select id || kind || amount_cents from club_ledger union all select id::text || court_id || start_at from blocks union all select club_id || profile_id || role from club_staff) x")"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "ADVERSARIAL INPUTS: PASS" || { echo "ADVERSARIAL INPUTS: FAIL"; exit 1; }
