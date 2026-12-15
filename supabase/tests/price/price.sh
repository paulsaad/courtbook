#!/usr/bin/env bash
# 0130 transaction-safe price acceptance: scenarios Q1–Q18 of the 7 Dec assignment (§1), on a real database with real
# concurrent sessions. After every scenario the booking, payment and attempt records are read back. LOCAL ONLY / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/price/price.sh
# CONTROL=nocheck   reserve_quoted does not compare what was recorded with the accepted quote: Q2, Q7, Q15 must FAIL.
# CONTROL=nosub     the reservation is not undone on a price change (the comparison runs after it, outside the block):
#                   Q2's "nothing recorded" must FAIL.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
DB=courtbook_price
status=0
QUIET="-c 'set client_min_messages to warning'"
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '"'"'$DB'"'"' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 $QUIET -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 $QUIET -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 2; }
done
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 $QUIET -f supabase/seed.sql >/dev/null || exit 2

case "${CONTROL:-}" in
  nocheck) $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<'SQL' || exit 2
create or replace function quote_money_equal(a jsonb, b jsonb) returns boolean language sql immutable as $$ select true $$;
SQL
  sed -n '/^create or replace function reserve_quoted/,/^end \$\$;/p' supabase/migrations/0130_price_acceptance.sql \
    | sed "s/if p_quote->>'payment_mode' <> v_mode or not quote_money_equal(v_rec, p_quote) then/if false then/" \
    | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL nocheck: the recorded price is not compared";;
  nosub) sed -n '/^create or replace function reserve_quoted/,/^end \$\$;/p' supabase/migrations/0130_price_acceptance.sql \
    | sed "s/raise exception 'zz_price_changed';/return jsonb_build_object('result', 'price_changed', 'quote', booking_quote(p_court, p_start, p_end));/" \
    | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL nosub: a price change answers without undoing the reservation";;
esac

q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
check() { if echo "$2" | tr "\n" " " | sed "s/ $//" | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1'; set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';"; }
svc() { echo "set local role service_role; set local request.jwt.claim.sub = '';"; }
U() { printf 'c1300000-0000-4000-8000-%012d' "$1"; }
T() { printf 'a1300000-0000-4000-8000-%012d' "$1"; }    # operation tokens
P1=$(U 1); P2=$(U 2); P3=$(U 3); P4=$(U 4); P5=$(U 5); STAFF=$(U 9)
slot() { echo "((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '$1 day' + interval '$((8 + $2)) hours') at time zone 'Asia/Beirut')"; }

$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
insert into auth.users (id, phone) values ('$P1','+96172130001'), ('$P2','+96172130002'), ('$P3','+96172130003'),
  ('$P4','+96172130004'), ('$P5','+96172130005'), ('$STAFF','+96172130009');
update profiles set name = 'zz p ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('$P1','$P2','$P3','$P4','$P5','$STAFF');
insert into club_staff (club_id, profile_id) select id, '$STAFF' from clubs where slug = 'batroun';
-- 0.9.0 (club roles, 0136; numbered or drafts): a new member is a receptionist; this pre-0.9.0 staff member changes
-- prices (Q16), which is a manager's at 0.9.0 (set_club_base_prices rank 2): 0136's rule for existing members.
update club_staff set role = 'manager' where profile_id = '$STAFF' and exists (select 1 from pg_class where oid = to_regclass('public.club_access_log'));
update clubs set max_upcoming_bookings = 20, booking_window_days = 30, payment_mode = 'simulated', service_fee_usd = 1 where slug = 'batroun';
SQL
CLUB=$($PSQL -At -d $DB -c "select id from clubs where slug = 'batroun'")
COURT() { $PSQL -At -d $DB -c "select id from courts where name = 'Padel $1'"; }
C1=$(COURT 1); C2=$(COURT 2); C3=$(COURT 3)
sql() { $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "$1" >/dev/null; }
price() { sql "update price_rules set price_usd = $1 where club_id = '$CLUB' and label = 'off-peak' and court_id is null"; }
fee() { sql "update clubs set service_fee_usd = $1 where id = '$CLUB'"; }
mode() { sql "update clubs set payment_mode = '$1' where id = '$CLUB'"; }
reset() { price 20; fee 1; mode simulated; }
# quote <player> <court> <day> <hour>: the authoritative quote for one hour
quote() { q "$(as $1) select booking_quote('$2', $(slot $3 $4), $(slot $3 $4) + interval '1 hour');" | tail -1; }
# rq <player> <court> <day> <hour> <token> <quote json>: reserve_quoted's answer (or ERR …)
rq() { q "$(as $1) select reserve_quoted('$2', $(slot $3 $4), $(slot $3 $4) + interval '1 hour', '$5', '$6'::jsonb);" | tail -1; }
j() { echo "$1" | jq -r "$2" 2>/dev/null; }
# rec <court> <day> <hour>: every live booking at that hour, with its payment
rec() { q "select count(*) || ':' || coalesce(string_agg(b.player_id::text || ' ' || b.status || ' ' || b.price_usd || '/' || b.fee_usd
  || ' ' || coalesce(p.kind || ' ' || p.amount_usd || '/' || p.fee_usd || '/' || p.total_usd || ' ' || p.status, 'nopay'), ';'), '')
  from bookings b left join payments p on p.booking_id = b.id
  where b.court_id = '$1' and b.start_at = $(slot $2 $3) and b.status in ('pending', 'confirmed');"; }
tot() { q "select (select count(*) from bookings) || ' ' || (select count(*) from payments) || ' ' || (select count(*) from payment_attempts) || ' '
  || (select count(*) from bookings where status = 'pending') || ' ' || (select count(*) from bookings where status = 'expired');"; }
money() { j "$1" '[.court_price, .platform_fee, .online_amount, .at_club_amount, .total] | map(. + 0 | tostring) | join(" ")'; }
# the race scenarios wait for the real state of the other sessions, not for a guessed delay
act() { $PSQL -At -d $DB -X -c "select count(*) from pg_stat_activity where datname = '$DB' and $1"; }
until_n() { local i=0; until [ "$(act "$1")" -ge "$2" ]; do sleep 0.05; i=$((i+1)); [ $i -gt 200 ] && { echo "TIMEOUT waiting for: $1"; status=1; return; }; done; }
sleeping() { until_n "state = 'active' and query like '%pg_sleep%' and pid <> pg_backend_pid()" 1; }
waiting_lock() { until_n "wait_event_type = 'Lock'" 1; }

echo "--- Q1 price unchanged (each payment model)"
reset
Q=$(quote $P1 $C1 3 1); check "Q1a quote: simulated, \$20 + \$1 fee, all online" "$(j "$Q" .payment_mode) $(j "$Q" .currency) $(money "$Q")" "^simulated USD 20 1 21 0 21$"
R=$(rq $P1 $C1 3 1 $(T 1) "$Q")
check "Q1b reserved and held at the accepted quote" "$(j "$R" .result) $(j "$R" .replayed) $(money "$(j "$R" .quote)")" "^held false 20 1 21 0 21$"
check "Q1c records: one pending booking 20/1, one court+fee payment 20/1/21" "$(rec $C1 3 1)" "^1:$P1 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending$"
mode fee_online
Q=$(quote $P2 $C1 3 2); check "Q1d quote fee_online: \$1 online, \$20 at the club" "$(j "$Q" .payment_mode) $(money "$Q")" "^fee_online 20 1 1 20 21$"
R=$(rq $P2 $C1 3 2 $(T 2) "$Q"); check "Q1e held, fee-only payment 0/1/1" "$(j "$R" .result) $(rec $C1 3 2)" "^held 1:$P2 pending 20.00/1.00 fee_only 0.00/1.00/1.00 pending$"
mode at_desk
Q=$(quote $P3 $C1 3 3); check "Q1f quote at_desk: nothing online, no fee" "$(j "$Q" .payment_mode) $(money "$Q")" "^at_desk 20 0 0 20 20$"
R=$(rq $P3 $C1 3 3 $(T 3) "$Q"); check "Q1g booked, confirmed at 20/0, no payment" "$(j "$R" .result) $(j "$R" .status) $(rec $C1 3 3)" "^booked confirmed 1:$P3 confirmed 20.00/0.00 nopay$"
mode fee_online; fee 0
Q=$(quote $P4 $C1 3 4); R=$(rq $P4 $C1 3 4 $(T 4) "$Q")
check "Q1h fee_online with a \$0 fee: booked at once, no payment, the quote says so" "$(j "$Q" .payment_mode) $(money "$Q") $(j "$R" .result) $(rec $C1 3 4)" "^fee_online 20 0 0 20 20 booked 1:$P4 confirmed 20.00/0.00 nopay$"

echo "--- Q2 price increases between quote and reservation"
reset
OTHER=$(rq $P1 $C2 3 5 $(T 20) "$(quote $P1 $C2 3 5)")      # P1's other hold: hold_slot would expire it
Q=$(quote $P1 $C1 4 1); price 40; B0=$(tot)
R=$(rq $P1 $C1 4 1 $(T 21) "$Q")
check "Q2a price_changed with the new authoritative quote" "$(j "$R" .result) $(money "$(j "$R" .quote)")" "^price_changed 40 1 41 0 41$"
check "Q2b nothing booked, held or paid at that hour" "$(rec $C1 4 1)" "^0:$"
check "Q2c no record anywhere changed (bookings, payments, attempts, pending, expired)" "$(tot)" "^$B0$"
check "Q2d the player's other hold was not expired by the refused attempt" "$(q "select status from bookings where id = '$(j "$OTHER" .booking_id)';")" "^pending$"
R=$(rq $P1 $C1 4 1 $(T 21) "$(j "$R" .quote)")
check "Q2e accepting the revised quote with the same token reserves at \$40" "$(j "$R" .result) $(rec $C1 4 1)" "^held 1:$P1 pending 40.00/1.00 court_and_fee 40.00/1.00/41.00 pending$"

echo "--- Q3 price decreases"
reset; Q=$(quote $P2 $C1 4 2); price 15; B0=$(tot)
R=$(rq $P2 $C1 4 2 $(T 30) "$Q")
check "Q3a a decrease is a change too: price_changed at \$15, nothing recorded" "$(j "$R" .result) $(money "$(j "$R" .quote)") $(rec $C1 4 2) $(tot)" "^price_changed 15 1 16 0 16 0: $B0$"
R=$(rq $P2 $C1 4 2 $(T 30) "$(j "$R" .quote)")
check "Q3b accepted, held at \$15" "$(j "$R" .result) $(rec $C1 4 2)" "^held 1:$P2 pending 15.00/1.00 court_and_fee 15.00/1.00/16.00 pending$"

echo "--- Q4 platform fee changes"
reset; Q=$(quote $P3 $C1 4 3); fee 2.5; B0=$(tot)
R=$(rq $P3 $C1 4 3 $(T 40) "$Q")
check "Q4a price_changed with the new fee, nothing recorded" "$(j "$R" .result) $(money "$(j "$R" .quote)") $(rec $C1 4 3) $(tot)" "^price_changed 20 2.5 22.5 0 22.5 0: $B0$"
R=$(rq $P3 $C1 4 3 $(T 40) "$(j "$R" .quote)")
check "Q4b accepted, held with the \$2.50 fee" "$(j "$R" .result) $(rec $C1 4 3)" "^held 1:$P3 pending 20.00/2.50 court_and_fee 20.00/2.50/22.50 pending$"

echo "--- Q5 payment model changes"
reset; Q=$(quote $P4 $C1 4 4); mode fee_online; B0=$(tot)
R=$(rq $P4 $C1 4 4 $(T 50) "$Q")
check "Q5a simulated → fee_online: price_changed, new model and split, nothing recorded" "$(j "$R" .result) $(j "$R" .quote.payment_mode) $(money "$(j "$R" .quote)") $(rec $C1 4 4) $(tot)" "^price_changed fee_online 20 1 1 20 21 0: $B0$"
mode at_desk; Q=$(quote $P4 $C1 4 5); mode simulated; B0=$(tot)
R=$(rq $P4 $C1 4 5 $(T 51) "$Q")
check "Q5b at_desk → simulated (same court price, but now paid online): price_changed, nothing recorded" "$(j "$R" .result) $(j "$R" .quote.payment_mode) $(rec $C1 4 5) $(tot)" "^price_changed simulated 0: $B0$"
# Q5c the model switches WHILE the call runs: it read at_desk, then waits on the club row that staff hold for the switch
mode at_desk; Q=$(quote $P5 $C1 4 6); B0=$(tot)
( printf '%s\n' "begin;" "select 1 from clubs where id = '$CLUB' for update;" "select pg_sleep(2);" \
    "update clubs set payment_mode = 'simulated' where id = '$CLUB';" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) &
sleeping; ( rq $P5 $C1 4 6 $(T 52) "$Q" > /tmp/price_q5c ) &
waiting_lock; wait; R=$(cat /tmp/price_q5c)
check "Q5c switched during the call (book_at_desk refuses wrong_payment_mode): price_changed, nothing recorded" "$(j "$R" .result) $(j "$R" .quote.payment_mode) $(rec $C1 4 6) $(tot)" "^price_changed simulated 0: $B0$"

echo "--- Q6 currency mismatch"
reset; Q=$(quote $P1 $C1 5 1); B0=$(tot)
R=$(rq $P1 $C1 5 1 $(T 60) "$(echo "$Q" | jq -c '.currency = "LBP"')")
check "Q6 a quote in another currency is not the price: price_changed (USD), nothing recorded" "$(j "$R" .result) $(j "$R" .quote.currency) $(rec $C1 5 1) $(tot)" "^price_changed USD 0: $B0$"

echo "--- Q7 price changes during the reservation (committed between its statements)"
# Inserting or updating a price rule locks the club row (price_rules_no_overlap, 0019), so it queues behind a reservation
# (which holds the club row FOR SHARE). DELETING a rule takes no club lock: removing a court's own price makes the
# club-wide one apply, while a reservation is mid-way. Both are exercised.
reset; sql "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$CLUB', '$C1', 127, '08:00', '17:00', 25, 'court 1')"
Q=$(quote $P2 $C1 5 2); B0=$(tot)
check "Q7 (setup) court 1 has its own \$25 price" "$(j "$Q" .court_price)" "^25"
( printf '%s\n' "begin;" "select 1 from profiles where id = '$P2' for update;" "select pg_sleep(2);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) &
sleeping
( rq $P2 $C1 5 2 $(T 70) "$Q" > /tmp/price_q7 ) &
waiting_lock          # it holds the club row and waits for the player row; hold_slot has not priced yet
check "Q7 (setup) the reservation is inside its transaction, waiting" "$(act "wait_event_type = 'Lock' and query like '%reserve_quoted%'")" "^1$"
t0=$(date +%s%N); sql "delete from price_rules where club_id = '$CLUB' and court_id = '$C1'"; ms=$(( ($(date +%s%N) - t0) / 1000000 ))
check "Q7 (setup) the court's price was removed while the reservation waited (${ms} ms)" "$(act "wait_event_type = 'Lock' and query like '%reserve_quoted%'") $([ $ms -lt 500 ] && echo at_once)" "^1 at_once$"
wait; R=$(cat /tmp/price_q7)
check "Q7a the price that changed mid-call is caught: price_changed at the club's \$20" "$(j "$R" .result) $(money "$(j "$R" .quote)")" "^price_changed 20 1 21 0 21$"
check "Q7b nothing recorded" "$(rec $C1 5 2) $(tot)" "^0: $B0$"
reset; Q=$(quote $P2 $C1 5 2)
( printf '%s\n' "begin;" "select 1 from profiles where id = '$P2' for update;" "select pg_sleep(1.5);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) &
sleeping; ( rq $P2 $C1 5 2 $(T 71) "$Q" > /tmp/price_q7 ) &
waiting_lock; t0=$(date +%s%N); price 40; ms=$(( ($(date +%s%N) - t0) / 1000000 )); wait; R=$(cat /tmp/price_q7)
check "Q7c a rule UPDATE during the call waits for it (${ms} ms): held at the accepted \$20; the next quote is \$40" \
  "$(j "$R" .result) $(rec $C1 5 2) $([ $ms -ge 300 ] && echo waited) $(j "$(quote $P1 $C1 5 3)" '.court_price + 0')" \
  "^held 1:$P2 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending waited 40$"

echo "--- Q8 the price changes again after the player accepted the revised quote"
reset; Q=$(quote $P3 $C1 5 3); price 40
R=$(rq $P3 $C1 5 3 $(T 80) "$Q"); Q2=$(j "$R" .quote); price 45; B0=$(tot)
R=$(rq $P3 $C1 5 3 $(T 80) "$Q2")
check "Q8a the accepted \$40 is not the price any more: price_changed at \$45, nothing recorded" "$(j "$R" .result) $(money "$(j "$R" .quote)") $(rec $C1 5 3) $(tot)" "^price_changed 45 1 46 0 46 0: $B0$"
R=$(rq $P3 $C1 5 3 $(T 80) "$(j "$R" .quote)")
check "Q8b accepted, held at \$45, the same token throughout" "$(j "$R" .result) $(rec $C1 5 3)" "^held 1:$P3 pending 45.00/1.00 court_and_fee 45.00/1.00/46.00 pending$"

echo "--- Q9 another player reserves while the first considers the revised price"
reset; Q=$(quote $P4 $C1 5 4); price 40
R=$(rq $P4 $C1 5 4 $(T 90) "$Q"); QN=$(j "$R" .quote)
R2=$(rq $P5 $C1 5 4 $(T 91) "$(quote $P5 $C1 5 4)")
R=$(rq $P4 $C1 5 4 $(T 90) "$QN")
check "Q9 the other player holds it; the first is refused slot_taken and has nothing" "$(j "$R2" .result) $R $(rec $C1 5 4)" "^held ERR slot_taken 1:$P5 pending 40.00/1.00 court_and_fee 40.00/1.00/41.00 pending$"

echo "--- Q10 reservation succeeds but the answer is lost; Q11 retry with the same operation identity"
reset; Q=$(quote $P1 $C1 6 1)
R=$(rq $P1 $C1 6 1 $(T 100) "$Q"); B=$(j "$R" .booking_id); B0=$(tot)
R=$(rq $P1 $C1 6 1 $(T 100) "$Q")
check "Q10 the retry returns that booking (replayed), no second booking or payment" "$(j "$R" .result) $(j "$R" .replayed) $([ "$(j "$R" .booking_id)" = "$B" ] && echo same) $(tot)" "^held true same $B0$"
price 40; R=$(rq $P1 $C1 6 1 $(T 100) "$(quote $P1 $C1 6 1)")
check "Q11a a retry after a price change keeps the price first accepted (\$20), whatever quote it carries" "$(j "$R" .result) $(j "$R" .replayed) $(money "$(j "$R" .quote)") $(rec $C1 6 1) $(tot)" "^held true 20 1 21 0 21 1:$P1 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending $B0$"
R=$(rq $P1 $C1 6 2 $(T 100) "$(quote $P1 $C1 6 2)")
check "Q11b the same token for another hour is refused token_reused" "$R $(rec $C1 6 2)" "^ERR token_reused 0:$"
reset; Q=$(quote $P2 $C1 6 3); B0=$(tot)
for i in 1 2 3; do ( rq $P2 $C1 6 3 $(T 110) "$Q" > /tmp/price_q11_$i ) & done; wait
check "Q11c three concurrent submissions with one token: one booking, one payment, all three answer it" \
  "$(for i in 1 2 3; do j "$(cat /tmp/price_q11_$i)" .booking_id; done | sort -u | wc -l) $(for i in 1 2 3; do j "$(cat /tmp/price_q11_$i)" .replayed; done | sort | tr '\n' ' ')$(rec $C1 6 3)" \
  "^1 false true true 1:$P2 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending$"

echo "--- Q19 a replayed token whose hold has since ended (§2 with Aux: never reported as booked)"
reset; R=$(rq $P5 $C2 6 5 $(T 115) "$(quote $P5 $C2 6 5)"); B=$(j "$R" .booking_id)
sql "update bookings set status = 'expired' where id = '$B'; update payments set status = 'expired' where booking_id = '$B'"; B0=$(tot)
R=$(rq $P5 $C2 6 5 $(T 115) "$(quote $P5 $C2 6 5)")
check "Q19 the same token after the hold expired: 'ended' with its status, that booking, nothing new" "$(j "$R" .result) $(j "$R" .status) $(j "$R" .replayed) $([ "$(j "$R" .booking_id)" = "$B" ] && echo same) $(tot)" "^ended expired true same $B0$"

echo "--- Q12 quote for another court; Q13 quote for another time"
reset; B0=$(tot)
R=$(rq $P3 $C1 6 4 $(T 120) "$(quote $P3 $C2 6 4)")
check "Q12 refused quote_mismatch, nothing recorded" "$R $(rec $C1 6 4) $(rec $C2 6 4) $(tot)" "^ERR quote_mismatch 0: 0: $B0$"
R=$(rq $P3 $C1 6 4 $(T 121) "$(quote $P3 $C1 6 5)")
check "Q13 refused quote_mismatch, nothing recorded" "$R $(rec $C1 6 4) $(rec $C1 6 5) $(tot)" "^ERR quote_mismatch 0: 0: $B0$"

echo "--- Q14 malformed quotes"
Q=$(quote $P3 $C1 6 6); B0=$(tot); bad=""
for m in 'null' '[]' '"x"' 'del(.total)' 'del(.court_id)' '.v = 2' '.v = "1"' '.total = "21"' '.court_price = -20' '.total = 21.001' \
         '.court_id = "nope"' '.start_at = "tomorrow-ish"' '.payment_mode = 7' '.platform_fee = null'; do
  r=$(rq $P3 $C1 6 6 $(T 140) "$(echo "$Q" | jq -c "$m")"); [ "$r" = "ERR bad_quote" ] || bad="$bad [$m → $r]"
done
r=$(q "$(as $P3) select reserve_quoted('$C1', $(slot 6 6), $(slot 6 6) + interval '1 hour', '$(T 141)', null);" | tail -1); [ "$r" = "ERR bad_quote" ] || bad="$bad [sql null → $r]"
check "Q14 every malformed quote is refused bad_quote, nothing recorded" "${bad:-all} $(rec $C1 6 6) $(tot)" "^all 0: $B0$"

echo "--- Q15 manipulated client amounts"
reset; Q=$(quote $P4 $C1 7 1); B0=$(tot)
R=$(rq $P4 $C1 7 1 $(T 150) "$(echo "$Q" | jq -c '.court_price = 1 | .online_amount = 2 | .total = 2')")
check "Q15a a lowered amount is not booked: price_changed with the real \$21, nothing recorded" "$(j "$R" .result) $(money "$(j "$R" .quote)") $(rec $C1 7 1) $(tot)" "^price_changed 20 1 21 0 21 0: $B0$"
R=$(rq $P4 $C1 7 1 $(T 150) "$(echo "$Q" | jq -c '.payment_mode = "at_desk" | .online_amount = 0 | .at_club_amount = 21')")
check "Q15b claiming pay-at-the-club where the club takes payment online: price_changed, nothing recorded" "$(j "$R" .result) $(rec $C1 7 1) $(tot)" "^price_changed 0: $B0$"
R=$(rq $P4 $C1 7 1 $(T 150) "$(echo "$Q" | jq -c '.total = 25')")
check "Q15c a raised total is a mismatch too (never charged more than shown)" "$(j "$R" .result) $(rec $C1 7 1)" "^price_changed 0:$"
R=$(rq $P4 $C1 7 1 $(T 150) "$(echo "$Q" | jq -c '.court_price = 20.0 | .total = 21.00')")
check "Q15d the same amounts written differently (20.0, 21.00) are the same price: held at \$20" "$(j "$R" .result) $(rec $C1 7 1)" "^held 1:$P4 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending$"

echo "--- Q16 staff change pricing concurrently (set_club_base_prices locks the club row)"
reset; Q=$(quote $P5 $C1 7 2); B0=$(tot)
( printf '%s\n' "begin;" "$(as $STAFF) select set_club_base_prices('$CLUB', 35, '[]'::jsonb, true);" "select pg_sleep(1.0);" "commit;" \
    | $PSQL -d $DB -X -q >/tmp/price_q16a 2>&1 ) &
sleeping; ( rq $P5 $C1 7 2 $(T 160) "$Q" > /tmp/price_q16 ) &
waiting_lock; wait; R=$(cat /tmp/price_q16)
check "Q16a staff first: the reservation waits, then sees \$35 and answers price_changed; nothing recorded" "$(j "$R" .result) $(j "$R" '.quote.court_price + 0') $(rec $C1 7 2) $(tot)" "^price_changed 35 0: $B0$"
sql "delete from price_rules where club_id = '$CLUB'"
sql "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$CLUB', null, 127, '08:00', '17:00', 20, 'off-peak'), ('$CLUB', null, 127, '17:00', '23:00', 30, 'peak')"
reset; Q=$(quote $P5 $C1 7 3)
( printf '%s\n' "\\set VERBOSITY terse" "begin;" "$(as $P5) select reserve_quoted('$C1', $(slot 7 3), $(slot 7 3) + interval '1 hour', '$(T 161)', '$Q'::jsonb)->>'result';" \
    "select pg_sleep(1.5);" "commit;" | $PSQL -d $DB -X -q -At >/tmp/price_q16b 2>&1 ) &
sleeping; t0=$(date +%s%N)
S=$(q "$(as $STAFF) select set_club_base_prices('$CLUB', 35, '[]'::jsonb, true);"); ms=$(( ($(date +%s%N) - t0) / 1000000 )); wait
grep -q ERR <<<"$S" && echo "     staff change: $S"
check "Q16b reservation first: held at the accepted \$20; the staff change waited for it (${ms} ms) and applies to new quotes" \
  "$(grep -E 'held|ERR' /tmp/price_q16b) $(rec $C1 7 3) $([ $ms -ge 300 ] && echo waited) $(j "$(quote $P1 $C1 7 4)" '.court_price + 0')" \
  "^held 1:$P5 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending waited 35$"
sql "delete from price_rules where club_id = '$CLUB'"
sql "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$CLUB', null, 127, '08:00', '17:00', 20, 'off-peak'), ('$CLUB', null, 127, '17:00', '23:00', 30, 'peak')"

echo "--- Q17 existing hold followed by a pricing change; Q18 payment confirmation after it"
reset; R=$(rq $P1 $C1 8 1 $(T 170) "$(quote $P1 $C1 8 1)"); PAY=$(j "$R" .payment_id); B=$(j "$R" .booking_id)
price 40; fee 3
check "Q17a the hold keeps its recorded \$20 + \$1 after the change (never repriced)" "$(rec $C1 8 1)" "^1:$P1 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending$"
check "Q17b a fresh quote for another hour shows the new price; the hold's slot is taken for anyone else" \
  "$(money "$(quote $P2 $C1 8 2)") $(rq $P2 $C1 8 1 $(T 171) "$(quote $P2 $C1 8 1)")" "^40 3 43 0 43 ERR slot_taken$"
check "Q18a confirming at the new total (\$43) is refused amount_mismatch; the hold is unchanged" \
  "$(q "$(svc) select confirm_payment('$PAY', 'sim-q18-a', 43);") $(rec $C1 8 1)" "^ERR amount_mismatch 1:$P1 pending 20.00/1.00 court_and_fee 20.00/1.00/21.00 pending$"
check "Q18b confirming at the recorded \$21 confirms at \$20 + \$1" \
  "$(q "$(svc) select confirm_payment('$PAY', 'sim-q18-b', 21);") $(rec $C1 8 1)" "^confirmed 1:$P1 confirmed 20.00/1.00 court_and_fee 20.00/1.00/21.00 paid$"
# fee_online: an attempt started after a fee change charges the fee recorded on the hold
reset; mode fee_online
R=$(rq $P2 $C1 8 3 $(T 180) "$(quote $P2 $C1 8 3)"); PAY=$(j "$R" .payment_id)
fee 4; price 50
A=$(q "$(as $P2) select attempt_id || ' ' || amount_usd || ' ' || currency from start_payment_attempt('$PAY', '$(T 181)');" | tail -1)
check "Q18c an attempt started after the fee rose to \$4 asks for the \$1 recorded on the hold" "$(echo "$A" | cut -d' ' -f2-)" "^1.00 USD$"
AT=$(echo "$A" | cut -d' ' -f1)
check "Q18d a provider receipt for the new \$4 is not accepted as payment (wrong_amount); nothing confirmed" \
  "$(q "$(svc) select record_attempt_result('$AT', 'succeeded', 'prov-q18-d', 4, 'USD');") $(q "select status from bookings where id = '$(j "$R" .booking_id)';")" "^wrong_amount pending$"
R2=$(rq $P3 $C1 8 4 $(T 182) "$(quote $P3 $C1 8 4)")
A=$(q "$(as $P3) select attempt_id from start_payment_attempt('$(j "$R2" .payment_id)', '$(T 183)');" | tail -1)
check "Q18e a receipt for the recorded fee confirms the booking at the recorded court price" \
  "$(q "$(svc) select record_attempt_result('$A', 'succeeded', 'prov-q18-e', 4, 'USD');") $(rec $C1 8 4)" "^confirmed 1:$P3 confirmed 50.00/4.00 fee_only 0.00/4.00/4.00 paid$"

# FIXTURES=<file>: the real answers of this database for the app's contract tests (Aux, #345): one quote per payment mode,
# held, booked, price_changed, replayed, and the refusals. Written from what the functions actually returned here.
if [ -n "${FIXTURES:-}" ]; then
  reset
  QS=$(quote $P5 $C3 9 1); RS=$(rq $P5 $C3 9 1 $(T 200) "$QS"); RR=$(rq $P5 $C3 9 1 $(T 200) "$QS")
  price 33; RC=$(rq $P4 $C3 9 2 $(T 201) "$(quote $P4 $C3 9 2 | jq -c '.court_price = 20 | .online_amount = 21 | .total = 21')"); reset
  mode fee_online; QF=$(quote $P4 $C3 9 3); RF=$(rq $P4 $C3 9 3 $(T 202) "$QF")
  mode at_desk; QD=$(quote $P3 $C3 9 4); RD=$(rq $P3 $C3 9 4 $(T 203) "$QD"); reset
  EM=$(rq $P2 $C3 9 5 $(T 204) "$(quote $P2 $C2 9 5)"); EB=$(rq $P2 $C3 9 5 $(T 205) '{"v":1}')
  jq -n --argjson qs "$QS" --argjson rs "$RS" --argjson rr "$RR" --argjson rc "$RC" --argjson qf "$QF" --argjson rf "$RF" \
        --argjson qd "$QD" --argjson rd "$RD" --arg em "${EM#ERR }" --arg eb "${EB#ERR }" \
    '{note: "Real answers of booking_quote / reserve_quoted (0130) on a local database; generated by supabase/tests/price/price.sh FIXTURES=…",
      quote: {simulated: $qs, fee_online: $qf, at_desk: $qd},
      reserve: {held: $rs, replayed: $rr, price_changed: $rc, held_fee_online: $rf, booked_at_desk: $rd},
      errors: {quote_mismatch: $em, bad_quote: $eb}}' > "$FIXTURES"
  echo "fixtures written: $FIXTURES"
fi

echo "--- privileges"
check "P1 anon cannot reserve" "$(q "set local role anon; select reserve_quoted('$C1', $(slot 9 1), $(slot 9 1) + interval '1 hour', '$(T 190)', '{}'::jsonb);")" "permission denied"
reset
check "P2 anon can read a quote (browse before signing in)" "$(q "set local role anon; select booking_quote('$C1', $(slot 9 1), $(slot 9 1) + interval '1 hour')->>'total';")" "^21(\.00)?$"
check "P3 the helpers are not callable by players" "$(q "$(as $P1) select booking_recorded_quote('$B');")" "permission denied"

echo
[ $status = 0 ] && echo "price acceptance: all checks passed" || echo "price acceptance: FAILURES"
exit $status
