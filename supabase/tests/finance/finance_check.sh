#!/usr/bin/env bash
# Positive and negative fixtures for the read-only finance check (campaign WS4, supabase/tools/finance_check.sql).
#   negative: the records the payment simulator leaves behind (S01–S43, settled) give no finding;
#   positive: each check is shown one deliberate corruption, made inside a transaction that is rolled back, and must
#             name it;
#   read-only: the tool cannot write (a write slipped into its query fails, nothing changes), and it leaves every money
#             table byte-for-byte as it found it.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/finance/finance_check.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_paysim; status=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
KEEP_DB=1 PSQL="$PSQL" bash supabase/tests/payments/simulator/sim.sh > /tmp/finance_fixture_sim.log 2>&1 \
  || { tail -20 /tmp/finance_fixture_sim.log; echo "the simulator did not pass: no valid fixture"; exit 2; }
trap '$PSQL -q -X -d postgres -c "drop database if exists $DB" -c "drop database if exists ${DB}_bad" >/dev/null 2>&1' EXIT

# a corruption, then the check, in ONE transaction that is rolled back. Triggers are off for the corruption only.
findings() {
  printf '%s\n' "\\set ON_ERROR_STOP 1" "begin;" "set local session_replication_role = replica;" "$1" "set local session_replication_role = origin;" \
    "\\i supabase/tools/finance_check.sql" "rollback;" | $PSQL -X -q -At -F'|' -d $DB 2>&1 | grep -vE '^(BEGIN|ROLLBACK|SET)$'
}
expect() {   # name, corruption, check that must appear, severity
  local out; out=$(findings "$2")
  if echo "$out" | grep -q "^$3|$4|"; then ok "$1 → $3 ($(echo "$out" | grep "^$3|$4|" | head -1 | cut -d'|' -f4))"
  else bad "$1 (expected $3 $4)" "$(echo "$out" | head -4)"; fi
}

# ------------------------------------------------------------------ negative
n=$(findings "select 1 where false;" | grep -c .)
[ "$n" = 0 ] && ok "N1 the simulator's settled records (paid, refunded, owed back, late, extra, unmatched, wrong amount, club and player cancellations, deleted accounts): no finding" \
  || bad "N1 clean records give findings" "$(findings "select 1 where false;" | head -5)"
n=$(PSQL="$PSQL" DB=courtbook_test bash supabase/tools/finance_check.sh 2>/dev/null | grep -c .)
[ "$n" = 0 ] && ok "N2 the seeded local database: no finding" || bad "N2 seed gives findings"

# ------------------------------------------------------------------ positive: one corruption per check
PAID="(select p.id from payments p where p.kind = 'fee_only' and p.status = 'paid' order by p.created_at limit 1)"
KEPT="(select c.id from fee_charges c where c.disposition = 'kept' order by c.received_at limit 1)"
expect "P01 a paid payment whose booking says expired" \
  "update bookings set status = 'expired' where id = (select booking_id from payments where id = $PAID);" FC01 error
expect "P02 two charges with one provider reference" \
  "alter table fee_charges drop constraint fee_charges_provider_provider_ref_key;
   update fee_charges set provider_ref = (select provider_ref from fee_charges order by received_at limit 1) where id = (select id from fee_charges order by received_at desc limit 1);" FC02 error
expect "P03 a kept charge of another amount than the fee" \
  "update fee_charges set amount = 2.00 where id = $KEPT;" FC03 error
expect "P03b an attempt that asked a different amount than the payment" \
  "update payment_attempts set amount_usd = 1.50 where id = (select attempt_id from fee_charges where id = $KEPT);" FC03 error
expect "P04 one provider refund recorded against two charges" \
  "drop index fee_charges_refund_reference;
   update fee_charges set refund_reference = (select refund_reference from fee_charges where disposition = 'refunded' order by refunded_at limit 1)
   where id = (select id from fee_charges where disposition = 'refunded' order by refunded_at desc limit 1);" FC04 error
RAMT=$($PSQL -At -X -d $DB -c "select conname from pg_constraint where conrelid = 'fee_charges'::regclass and pg_get_constraintdef(oid) like '%refund_amount = amount%'")
expect "P05 a refund larger than the charge" \
  "alter table fee_charges drop constraint $RAMT; update fee_charges set refund_amount = amount + 4 where id = (select id from fee_charges where disposition = 'refunded' limit 1);" FC05 error
expect "P06 a fee owed back for eight days (warning)" \
  "update fee_charges set refund_due_at = now() - interval '8 days', received_at = now() - interval '8 days' where id = (select id from fee_charges where disposition = 'refund_due' and collected limit 1);" FC06 warning
expect "P06b a payment still pending while its booking has expired" \
  "update payments set status = 'pending' where id = (select p.id from payments p join bookings b on b.id = p.booking_id where b.status = 'expired' and p.status = 'refund_due' limit 1);
   update fee_charges set disposition = 'kept', reason = null, refund_due_at = null where false;" FC06 error
expect "P06c an attempt unresolved for three days (warning)" \
  "update payment_attempts set status = 'open', finished_at = null, provider_final_at = null, created_at = now() - interval '3 days' where id = (select id from payment_attempts where status = 'expired' limit 1);" FC06 warning
expect "P10a (0132) a second attempt of a payment started while its first was unresolved" \
  "update payment_attempts a set provider_final_at = (select max(created_at) + interval '1 minute' from payment_attempts x where x.payment_id = a.payment_id) where a.id = (select a1.id from payment_attempts a1 join payment_attempts a2 on a2.payment_id = a1.payment_id and a2.attempt_no = 2 where a1.attempt_no = 1 and a1.provider_final_at is not null limit 1);" FC10 error
expect "P10b (0132) an attempt started while the same player's other payment had an unresolved attempt" \
  "update payment_attempts set status = 'expired', end_reason = 'unknown_timeout', outcome = null, provider_ref = null, provider_final_at = null
   where id = (select a1.id from payment_attempts a1 join payments p1 on p1.id = a1.payment_id
               join payments p2 on p2.profile_id = p1.profile_id and p2.id <> p1.id
               join payment_attempts a2 on a2.payment_id = p2.id and a2.created_at > a1.created_at and a2.created_at < a1.created_at + interval '24 hours'
               order by a1.created_at limit 1);" FC10 error
expect "P10c (0132) an attempt the provider never answered, older than the 24 h window (warning)" \
  "update payment_attempts set status = 'expired', end_reason = 'unknown_timeout', provider_final_at = null, outcome = null, provider_ref = null, created_at = now() - interval '30 hours' where id = (select id from payment_attempts where status = 'expired' and end_reason = 'provider_expired' limit 1);" FC10 warning
expect "P07 a payment attached to a desk booking" \
  "update bookings set source = 'staff' where id = (select booking_id from payments where id = $PAID);" FC07 error
expect "P07b a confirmed booking whose fee is still unpaid" \
  "update bookings set status = 'confirmed', hold_expires_at = null where id = (select booking_id from payments where kind = 'fee_only' and status = 'pending' limit 1);" FC07 error
expect "P08 a paid payment whose charge record is missing" \
  "delete from fee_charges where id = (select id from fee_charges where payment_id = $PAID and disposition = 'kept');" FC08 error
expect "P08b a succeeded attempt without its charge" \
  "delete from fee_charges where id = (select id from fee_charges where reason = 'wrong_amount' limit 1);" FC08 error
expect "P09 a club-cancelled fee on a booking that is not cancelled (an undone cancellation)" \
  "update bookings set status = 'confirmed' where id = (select p.booking_id from fee_charges c join payments p on p.id = c.payment_id where c.reason = 'club_cancelled' limit 1);" FC09 error
expect "P09b a refund recorded before the money was received" \
  "update fee_charges set refunded_at = received_at - interval '1 hour' where id = (select id from fee_charges where disposition = 'refunded' limit 1);" FC09 error
# 9 Dec (WS5): FC11-FC15. Where a database constraint already forbids the corruption, the control drops it first: the
# check must not depend on the constraints it is meant to double-check.
ORPH=$($PSQL -At -X -d $DB -c "select conname from pg_constraint where conrelid = 'fee_charges'::regclass and pg_get_constraintdef(oid) like '%attempt_id IS NOT NULL) OR (reason = ''unmatched''%'")
expect "P11 an orphan charge (no attempt, not an unmatched provider record)" \
  "alter table fee_charges drop constraint $ORPH; update fee_charges set attempt_id = null where id = (select id from fee_charges where reason = 'not_confirmed' limit 1);" FC11 error
expect "P12 a missing refund obligation (a late success marked kept)" \
  "update fee_charges set disposition = 'kept', reason = null, refund_due_at = null where id = (select id from fee_charges where reason = 'not_confirmed' and payment_id is not null limit 1);" FC12 error
expect "P13 an incorrect currency on a kept charge" \
  "update fee_charges set currency = 'EUR' where id = $KEPT;" FC13 error
expect "P13b a payment in another currency" \
  "alter table payments drop constraint payments_fee_only_shape; update payments set currency = 'LBP' where id = $PAID;" FC13 error
expect "P14 a money column that is not exact (floating point)" \
  "alter table fee_charges alter column amount type double precision;" FC14 error
expect "P14b a booking's fee rewritten after its payment recorded it" \
  "update bookings set fee_usd = fee_usd + 1 where id = (select booking_id from payments where id = $PAID);" FC14 error
expect "P15 revenue counted twice (an extra charge on a paid payment marked kept)" \
  "drop index fee_charges_one_per_attempt; drop index fee_charges_one_kept;
   update fee_charges set disposition = 'kept', reason = null, refund_due_at = null where id = (select id from fee_charges where reason = 'extra_charge' limit 1);" FC15 error
expect "P15b a club paid out more than was collected for it" \
  "insert into club_payouts (club_id, amount_usd, note) select id, 999999, 'finance control' from clubs order by name limit 1;" FC15 error

# ------------------------------------------------------------------ read-only
$PSQL -q -X -d postgres -c "drop database if exists ${DB}_bad" -c "create database ${DB}_bad template $DB" >/dev/null 2>&1
sum() { $PSQL -At -X -d ${DB}_bad -c "select md5(string_agg(t, '' order by t)) from (
  select 'p' || x::text t from payments x union all select 'a' || x::text from payment_attempts x union all
  select 'c' || x::text from fee_charges x union all select 'b' || x::text from bookings x) y"; }
before=$(sum)
printf '%s\n' "delete from fee_charges;" > /tmp/finance_write.sql
PSQL="$PSQL" DB=${DB}_bad FINANCE_SQL=/tmp/finance_write.sql bash supabase/tools/finance_check.sh >/tmp/finance_write.out 2>&1; rc=$?
[ $rc = 2 ] && grep -q "read-only transaction" /tmp/finance_write.out && [ "$(sum)" = "$before" ] \
  && ok "R1 a write slipped into the tool's query is refused (read-only transaction); nothing changed" || bad "R1 write not refused" "rc=$rc $(tail -2 /tmp/finance_write.out)"
PSQL="$PSQL" DB=${DB}_bad bash supabase/tools/finance_check.sh >/dev/null 2>&1; rc=$?
[ $rc = 0 ] && [ "$(sum)" = "$before" ] && ok "R2 a run leaves payments, attempts, charges and bookings exactly as they were; exit 0 when clean" || bad "R2" "rc=$rc"
$PSQL -q -X -d ${DB}_bad -c "set session_replication_role = replica; delete from fee_charges where id = (select id from fee_charges where disposition = 'kept' limit 1)" >/dev/null
out=$(PSQL="$PSQL" DB=${DB}_bad FORMAT=json bash supabase/tools/finance_check.sh 2>/dev/null); rc=$?
[ $rc = 1 ] && echo "$out" | head -1 | grep -q '^{"check":"FC08","severity":"error"' && ok "R3 with an error: exit 1, findings as JSON lines" || bad "R3" "rc=$rc $(echo "$out" | head -2)"
out=$(PSQL="$PSQL" DB="postgresql://postgres@203.0.113.9:5432/postgres?connect_timeout=2" bash supabase/tools/finance_check.sh 2>&1); rc=$?
[ $rc = 2 ] && ok "R4 anything but a local database is refused (or unreachable): exit 2" || bad "R4" "rc=$rc $out"

echo; [ $status = 0 ] && echo "FINANCE CHECK FIXTURES: PASS" || echo "FINANCE CHECK FIXTURES: FAIL"
exit $status
