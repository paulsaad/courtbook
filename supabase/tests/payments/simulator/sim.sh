#!/usr/bin/env bash
# Provider-independent payment simulator (campaign WS1). Drives MatchSlot's real payment functions against a simulated
# provider (provider.sql: generic gateway behaviour, NOT Whish) in a SCRATCH copy of courtbook_test, scenario by
# scenario, and after EVERY scenario audits the authoritative records twice:
#   * supabase/tools/finance_check.sql — MatchSlot's own records agree with each other (WS4, read-only);
#   * provider_audit.sql — MatchSlot's records agree with what the provider actually did.
# At the end everything is settled (sweep + reconciliation) and audited strictly: every provider charge recorded
# exactly once, every recorded refund paid by the provider, and the money balances.
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/simulator/sim.sh
#   CONTROL=noguard  recording without the locks, idempotency and unique references → S01, S10 and every audit must FAIL
#   CONTROL=norefundcheck  complete_fee_refund records any amount and any second refund → S13c, S14b must FAIL
#   CONTROL=pre0132  0132 rolled back (payment state) → S25a, S25c, S28a, S31a, S36a, S36b must FAIL
set -u
cd "$(dirname "$0")/../../../.."
PSQL=${PSQL:-psql}; DB=courtbook_paysim; status=0; T=supabase/tests/payments/simulator
# a scratch copy of the local test database only: never a remote one
where=$($PSQL -At -X -d courtbook_test -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: needs the local courtbook_test (got '$where')"; exit 2;; esac
$PSQL -q -X -d postgres -c "drop database if exists $DB" -c "create database $DB template courtbook_test" >/dev/null 2>&1 || { echo "needs courtbook_test (run supabase/tests/run.sh)"; exit 2; }
[ "${KEEP_DB:-}" = 1 ] || trap '$PSQL -q -X -d postgres -c "drop database if exists $DB" >/dev/null' EXIT   # KEEP_DB=1: kept for the finance-check fixtures
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -f $T/provider.sql >/dev/null || exit 2

q()  { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1;" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$' | tail -1; }
sv() { q "set local role service_role; $1"; }
as() { q "set local role authenticated; set local request.jwt.claim.sub = '$1'; $2"; }
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "expected '$3', got '$2'"; }
U() { printf 'e7000000-0000-4000-8000-%012d' "$1"; }
ADMIN=$(U 999)
CLUB=$(q "select id from clubs where slug = 'batroun'")
at() { echo "(((current_date + $1)::timestamp + '$2'::time) at time zone 'Asia/Beirut')"; }

q "insert into auth.users (id, phone) select ('e7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '+9617077' || lpad(n::text, 4, '0') from generate_series(1, 200) n;
   insert into auth.users (id, phone) values ('$ADMIN', '+96170779999');
   update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'e7000000-%';
   update profiles set roles = '{player,admin}' where id = '$ADMIN';
   update clubs set payment_mode = 'fee_online', service_fee_usd = 1, hold_minutes = 10, max_upcoming_bookings = 20, cancel_cutoff_hours = 6 where id = '$CLUB';
   insert into courts (club_id, name, sport, sort) select '$CLUB', 'zz-sim-' || n, 'padel', 970 + n from generate_series(1, 120) n;
   insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
     select '$CLUB', id, 127, '00:00', '23:59', 25, 'sim' from courts where name like 'zz-sim-%';" >/dev/null

if [ "${CONTROL:-}" = noguard ]; then
  # the guard removed: a success is recorded without checking whether this attempt (or its reference) already has one
  q "alter table fee_charges drop constraint fee_charges_provider_provider_ref_key; drop index fee_charges_one_per_attempt; drop index fee_charges_one_kept;
     alter table payment_attempts drop constraint payment_attempts_provider_provider_ref_key;
     create or replace function paysim.verify(a uuid) returns text language plpgsql as \$\$
     declare s record; p uuid; begin
       select * into s from paysim.status(a);
       if s.state <> 'succeeded' then return 'pending'; end if;
       select payment_id into p from public.payment_attempts where id = a;
       perform pg_sleep(0.05);
       insert into public.fee_charges (provider, provider_ref, attempt_id, payment_id, club_id, amount, currency, collected, disposition)
         select 'whish', s.ref, a, p, club_id, s.amount, s.currency, true, 'kept' from public.payments where id = p;
       -- (provider_final_at: 0132's shape constraint; the defective recorder still writes rows the schema accepts)
       update public.payment_attempts set status = 'succeeded', outcome = 'confirmed', provider_ref = s.ref, finished_at = now(), provider_final_at = now() where id = a;
       update public.payments set status = 'paid', paid_at = now(), collected = true, provider_ref = a::text where id = p;
       update public.bookings set status = 'confirmed', hold_expires_at = null where id = (select booking_id from public.payments where id = p);
       return 'confirmed'; end \$\$;" >/dev/null
  echo "CONTROL noguard: recording without locks, idempotency or unique references"
elif [ "${CONTROL:-}" = norefundcheck ]; then
  q "drop index fee_charges_refund_reference; alter table fee_charges drop constraint if exists fee_charges_check4;
     create or replace function complete_fee_refund(p_charge uuid, p_amount numeric, p_method text, p_reference text) returns text
     language plpgsql security definer set search_path = public as \$\$
     begin
       if not is_admin() then raise exception 'forbidden'; end if;
       update fee_charges set disposition = 'refunded', refunded_at = now(), refunded_by = auth.uid(), refund_method = p_method,
              refund_reference = p_reference, refund_amount = p_amount where id = p_charge;
       update payments set status = 'refunded', refunded_at = now() where id = (select payment_id from fee_charges where id = p_charge);
       return 'refunded'; end \$\$;" >/dev/null
  # the refund_amount = amount check is a table constraint: keep its name generic and drop whatever enforces it
  for c in $($PSQL -At -X -d $DB -c "select conname from pg_constraint where conrelid = 'fee_charges'::regclass and pg_get_constraintdef(oid) like '%refund_amount = amount%'"); do
    q "alter table fee_charges drop constraint $c" >/dev/null; done
  echo "CONTROL norefundcheck: refunds recorded without amount or repetition checks"
elif [ "${CONTROL:-}" = pre0132 ]; then
  # the payment-state rules taken away: 0132's own rollback (0109/0110 behaviour: a new reservation at once, a timeout
  # taken as final, timed-out attempts never asked about again)
  $PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0132_down.sql >/dev/null || exit 2
  echo "CONTROL pre0132: payment state (0132) rolled back"
elif [ -n "${CONTROL:-}" ]; then echo "unknown CONTROL"; exit 2; fi

# ------------------------------------------------------------------ operations
pN=0; cN=0
# a fresh player / court in R (not in a subshell, so the counters advance)
nextp() { pN=$((pN + 1)); R=$(U $pN); }
nextc() { cN=$((cN + 1)); R=$(q "select id from courts where name = 'zz-sim-$cN'"); }
# hold as a player on a court, tomorrow+d at hh:mm for an hour: "booking payment" (the deployment's provider is the simulated gateway)
hold() {  # player court [day] [hh:mm]
  local r; r=$(as "$1" "select booking_id || ' ' || payment_id from t_hold_slot('$CLUB', '$2', $(at "${3:-3}" "${4:-10:00}"), $(at "${3:-3}" "${4:-10:00}") + interval '1 hour', gen_random_uuid())")
  q "update payments set provider = 'whish' where id = '${r#* }'" >/dev/null; echo "$r"; }
start() { as "$1" "select attempt_id from start_payment_attempt('$2', '${3:-$(q "select gen_random_uuid()")}')"; }   # player payment [request key]
recv()  { q "insert into paysim.received (attempt) values ('$1') on conflict do nothing" >/dev/null; }   # the provider got the start
pay()   { q "select paysim.pay('$1', ${2:-null}, '${3:-USD}', ${4:-null})"; }                            # the player pays: provider reference
verify(){ sv "select paysim.verify('$1')"; }                                                              # a callback / return page / sweep check
raw()   { sv "select record_attempt_result('$1', '$2', ${3:-null}, ${4:-null}, ${5:-null})"; }           # a stale or out-of-order provider answer
bstat() { q "select status from bookings where id = '$1'"; }
pstat() { q "select status from payments where id = '$1'"; }
astat() { q "select status || coalesce(':' || outcome, '') from payment_attempts where id = '$1'"; }
charges() { q "select coalesce(string_agg(disposition || coalesce(':' || reason, ''), ',' order by received_at, provider_ref), '') from fee_charges where payment_id = '$1'"; }
chargeid() { q "select id from fee_charges where provider = 'whish' and provider_ref = '$1'"; }
prefund() { q "insert into paysim.refunds (ref, charge_ref, amount) values ('$2', '$1', ${3:-(select amount from paysim.charges where ref = '$1')}) returning ref"; }   # the provider pays back
record_refund() { as "$ADMIN" "select complete_fee_refund('$1', ${3:-(select amount from fee_charges where id = '$1')}, 'provider_portal', '$2')"; }
age() { q "update bookings set hold_expires_at = hold_expires_at - interval '$1' where hold_expires_at is not null;
           update payment_attempts set created_at = created_at - interval '$1', hold_deadline = hold_deadline - interval '$1';
           update paysim.received set at = at - interval '$1'" >/dev/null
        # 0132: the time the provider resolved an attempt moves with the rest (the column is absent under CONTROL=pre0132)
        q "update payment_attempts set provider_final_at = provider_final_at - interval '$1' where provider_final_at is not null" >/dev/null; }

audit() {   # after every scenario: both auditors, non-strict; any error fails the scenario
  local a b
  a=$(PGOPTIONS="-c default_transaction_read_only=on" $PSQL -X -q -At -F'|' -d $DB -v ON_ERROR_STOP=1 -c "begin read only" -f supabase/tools/finance_check.sql -c rollback 2>&1 | grep -vE '^(BEGIN|ROLLBACK)$' | awk -F'|' '$2 != "warning"')
  b=$(PGOPTIONS="-c default_transaction_read_only=on" $PSQL -X -q -At -F'|' -d $DB -v ON_ERROR_STOP=1 -v strict="${2:-0}" -c "begin read only" -f $T/provider_audit.sql -c rollback 2>&1 | grep -vE '^(BEGIN|ROLLBACK)$' | awk -F'|' '$2 != "warning"')
  if [ -z "$a$b" ]; then ok "$1 authoritative records consistent (finance check + provider ledger)"; else bad "$1 authoritative records" "$(printf '%s\n%s' "$a" "$b" | grep . | head -6)"; fi
}

# ================================================================== S01 duplicate callbacks
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; G=$(pay "$A")
r1=$(verify "$A"); r2=$(verify "$A"); r3=$(verify "$A")
expect "S01a duplicate callbacks: first confirms, the next two change nothing" "$r1 $r2 $r3" "confirmed already_recorded already_recorded"
expect "S01b one kept charge, booking confirmed, payment paid" "$(charges "$Y") $(bstat "$B") $(pstat "$Y")" "kept confirmed paid"
audit S01

# ================================================================== S02 out-of-order callbacks
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; G=$(pay "$A")
r1=$(verify "$A"); r2=$(raw "$A" pending); r3=$(raw "$A" expired)
expect "S02 success, then a stale 'pending' and a stale 'expired' answer: the success stands" "$r1 $r2 $r3 $(astat "$A") $(bstat "$B")" "confirmed pending ignored succeeded:confirmed confirmed"
audit S02

# ================================================================== S03 success after failure
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"
q "update paysim.received set state = 'failed' where attempt = '$A'" >/dev/null
r1=$(verify "$A"); G=$(pay "$A"); r2=$(verify "$A")
expect "S03a the provider said failed, then took the money: the closed attempt is never revived — owed back" "$r1 $r2 $(charges "$Y")" "failed late refund_due:not_confirmed"
expect "S03b the hold is still the player's (pending) and the payment still pending: they can pay again" "$(bstat "$B") $(pstat "$Y")" "pending pending"
A2=$(start "$P" "$Y"); recv "$A2"; pay "$A2" >/dev/null; r3=$(verify "$A2")
expect "S03c the second attempt confirms; the late charge stays owed back" "$r3 $(charges "$Y") $(bstat "$B")" "confirmed refund_due:not_confirmed,kept confirmed"
audit S03

# ================================================================== S04 failure after success
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null; verify "$A" >/dev/null
q "update paysim.received set state = 'failed' where attempt = '$A'" >/dev/null
r1=$(raw "$A" failed); r2=$(verify "$A")
expect "S04 a failure reported after the success: ignored; the provider's evidence still says succeeded" "$r1 $r2 $(astat "$A") $(pstat "$Y")" "ignored already_recorded succeeded:confirmed paid"
audit S04

# ================================================================== S05 delayed success after the hold expired
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"
q "update bookings set hold_expires_at = now() - interval '1 minute' where id = '$B'; update payment_attempts set hold_deadline = now() - interval '1 minute' where id = '$A'" >/dev/null
pay "$A" >/dev/null; r=$(verify "$A")
expect "S05a paid after the deadline, slot still free: late, owed back, the hold ended (never confirmed late)" "$r $(bstat "$B") $(pstat "$Y") $(charges "$Y")" "late expired refund_due refund_due:not_confirmed"
# the slot was taken by someone else after the deadline, then the first player's money arrives
nextp; P1=$R; nextp; P2=$R; nextc; C=$R; read -r B1 Y1 < <(hold "$P1" "$C"); A1=$(start "$P1" "$Y1"); recv "$A1"
q "update bookings set hold_expires_at = now() - interval '1 minute' where id = '$B1'; update payment_attempts set hold_deadline = now() - interval '1 minute' where id = '$A1'" >/dev/null
read -r B2 Y2 < <(hold "$P2" "$C"); A2=$(start "$P2" "$Y2"); recv "$A2"; pay "$A2" >/dev/null; r2=$(verify "$A2")
pay "$A1" >/dev/null; r1=$(verify "$A1")
expect "S05b the slot went to another player: theirs confirmed; the late money owed back; one confirmed booking on the slot" \
  "$r2 $r1 $(bstat "$B2") $(charges "$Y1") $(q "select count(*) from bookings where court_id = '$C' and status = 'confirmed'")" "confirmed late confirmed refund_due:not_confirmed 1"
audit S05

# ================================================================== S06 lost callbacks
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null
expect "S06a paid, callback lost: nothing recorded yet" "$(bstat "$B") $(charges "$Y")" "pending "
sw=$(sv "select paysim.sweep()")
expect "S06b the sweep asks the provider: confirmed once" "$(echo "$sw" | tr ',' '\n' | grep -c confirmed) $(bstat "$B") $(charges "$Y")" "1 confirmed kept"
audit S06

# ================================================================== S07 lost responses
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); K=$(q "select gen_random_uuid()")
A=$(start "$P" "$Y" "$K"); A_again=$(start "$P" "$Y" "$K")
expect "S07a the pay request's answer was lost; the retry with the same key gets the same attempt (no second)" "$A_again $(q "select count(*) from payment_attempts where payment_id = '$Y'")" "$A 1"
recv "$A"; pay "$A" >/dev/null; verify "$A" >/dev/null   # committed; the server never saw the answer
r=$(verify "$A")
expect "S07b recording committed but its answer was lost: the retry says already recorded; one charge" "$r $(charges "$Y")" "already_recorded kept"
audit S07

# ================================================================== S08 invalid callback authentication
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"
r1=$(verify "$A")      # a forged "paid" callback for a real attempt: the server asks the provider, which has no charge
r2=$(as "$P" "select record_attempt_result('$A', 'succeeded', 'FORGED-1', 1, 'USD')")
r3=$(q "set local role anon; select record_attempt_result('$A', 'succeeded', 'FORGED-2', 1, 'USD')")
r4=$(sv "select paysim.verify('$(q "select gen_random_uuid()")')")
expect "S08a a forged success callback: the provider says pending, nothing recorded" "$r1 $(bstat "$B") $(charges "$Y")" "pending pending "
expect "S08b a player or an anonymous caller cannot record a result" "${r2:0:28}|${r3:0:28}" "ERR permission denied for fu|ERR permission denied for fu"
expect "S08c a callback naming an attempt that is not ours: refused, nothing recorded" "$r4" "ERR attempt_not_found"
audit S08

# ================================================================== S09 repeated payment references
nextp; P1=$R; nextp; P2=$R; nextc; C1=$R; nextc; C2=$R
read -r B1 Y1 < <(hold "$P1" "$C1"); A1=$(start "$P1" "$Y1"); recv "$A1"; read -r B2 Y2 < <(hold "$P2" "$C2"); A2=$(start "$P2" "$Y2"); recv "$A2"
q "insert into paysim.charges (ref, attempt, amount, currency) values ('G-DUP-1', '$A1', 1, 'USD') on conflict do nothing" >/dev/null
r1=$(verify "$A1"); r2=$(raw "$A2" succeeded "'G-DUP-1'" 1 "'USD'")
expect "S09 the provider reuses one reference for a second attempt: refused by name; the second booking unchanged" "$r1 $r2 $(bstat "$B2") $(charges "$Y2")" "confirmed ERR duplicate_provider_ref pending "
audit S09

# ================================================================== S10 concurrent confirmation
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null
rm -f /tmp/paysim_c_*; for i in 1 2 3 4 5 6 7 8; do (verify "$A" > /tmp/paysim_c_$i) & done
for i in 1 2 3 4; do (sv "select paysim.reconcile()" > /tmp/paysim_r_$i) & done; wait
expect "S10a 8 callbacks and 4 reconciliation runs at once: exactly one of the twelve confirmed, one charge, no errors" \
  "$(cat /tmp/paysim_c_* /tmp/paysim_r_* | tr ',' '\n' | grep -cE '^(confirmed|[^=]+=confirmed)$') $(q "select count(*) from fee_charges where payment_id = '$Y'") $(cat /tmp/paysim_c_* /tmp/paysim_r_* | grep -c ERR)" "1 1 0"
expect "S10b the booking confirmed once" "$(bstat "$B") $(pstat "$Y")" "confirmed paid"
audit S10

# ================================================================== S11 cancellation during payment
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"
rl=$(as "$P" "select release_hold('$B')"); pay "$A" >/dev/null; r=$(verify "$A")
expect "S11a the player released the hold while paying; the money arrived after: owed back, booking stays released" "$rl $r $(bstat "$B") $(charges "$Y")" "released late expired refund_due:not_confirmed"
# a race between the release and the success: whichever wins, the records agree
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null
(as "$P" "select release_hold('$B')" > /tmp/paysim_rel) & (verify "$A" > /tmp/paysim_ver) & wait
pair="$(cat /tmp/paysim_rel) $(cat /tmp/paysim_ver) $(bstat "$B") $(charges "$Y")"
case "$pair" in "released late expired refund_due:not_confirmed"|"already_confirmed confirmed confirmed kept") ok "S11b release and payment at the same moment: one consistent outcome ($pair)";; *) bad "S11b race" "$pair";; esac
# the club cancels a confirmed, paid booking: fee owed back; the player's own cancellation keeps it (D1)
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null; verify "$A" >/dev/null
q "insert into auth.users (id, phone) values ('$(U 900)', '+96170779900') on conflict do nothing; insert into club_staff (club_id, profile_id) values ('$CLUB', '$(U 900)') on conflict do nothing" >/dev/null
cc=$(as "$(U 900)" "select club_cancel_booking('$B', true)")
expect "S11c the club cancels a paid booking: the fee is owed back as club_cancelled" "$(bstat "$B") $(pstat "$Y") $(charges "$Y")" "cancelled refund_due refund_due:club_cancelled"
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null; verify "$A" >/dev/null
pc=$(as "$P" "select cancel_booking('$B')")
expect "S11d the player cancels their paid booking: the fee is kept (D1)" "$(bstat "$B") $(pstat "$Y") $(charges "$Y")" "cancelled paid kept"
audit S11

# ================================================================== S12 refund success   (on S11c's club-cancelled charge)
CC=$(q "select c.id from fee_charges c join payments p on p.id = c.payment_id join bookings b on b.id = p.booking_id where c.reason = 'club_cancelled' limit 1")
CREF=$(q "select provider_ref from fee_charges where id = '$CC'"); CY=$(q "select payment_id from fee_charges where id = '$CC'")
prefund "$CREF" RF-12 >/dev/null; r=$(record_refund "$CC" RF-12)
expect "S12 the provider paid back, the admin records it: refunded, the payment refunded" "$r $(q "select disposition from fee_charges where id = '$CC'") $(pstat "$CY")" "refunded refunded refunded"
audit S12

# ================================================================== S13 refund failure
# S03's late charge is owed back; the provider refuses the refund (nothing paid back)
LC=$(q "select id from fee_charges where reason = 'not_confirmed' order by received_at limit 1")
nextp; r1=$(as "$R" "select complete_fee_refund('$LC', 1, 'provider_portal', 'RF-13-X')")
expect "S13a a refund the provider refused is not recorded; a non-admin cannot record one anyway" "${r1} $(q "select disposition from fee_charges where id = '$LC'")" "ERR forbidden refund_due"
r2=$(record_refund "$LC" RF-13-Y 0.50)
expect "S13b a partial or different amount is refused (the whole charge is owed)" "$r2" "ERR refund_amount_mismatch"
r3=$(record_refund "$LC" RF-13-Z 2.00)
expect "S13c a refund larger than the charge is refused" "$r3" "ERR refund_amount_mismatch"
expect "S13d the charge is still owed back and still in the admin's queue" "$(q "select disposition from fee_charges where id = '$LC'") $(as "$ADMIN" "select count(*) from fee_refunds_due() where charge_id = '$LC'")" "refund_due 1"
audit S13

# ================================================================== S14 duplicate refund callbacks
LREF=$(q "select provider_ref from fee_charges where id = '$LC'")
prefund "$LREF" RF-14 >/dev/null
r1=$(record_refund "$LC" RF-14); r2=$(record_refund "$LC" RF-14); r3=$(record_refund "$LC" RF-14-OTHER)
expect "S14a the same refund recorded again: already_refunded; a different reference for the same charge: refused" "$r1 $r2 $r3" "refunded already_refunded ERR already_refunded"
OC=$(q "select id from fee_charges where disposition = 'refund_due' and collected and id <> '$LC' order by received_at limit 1")
r4=$(record_refund "$OC" RF-14)
expect "S14b one provider refund cannot settle two charges" "$r4 $(q "select disposition from fee_charges where id = '$OC'")" "ERR refund_reference_used refund_due"
audit S14

# ================================================================== S15 delayed refund callbacks
OREF=$(q "select provider_ref from fee_charges where id = '$OC'"); OY=$(q "select payment_id from fee_charges where id = '$OC'"); OB=$(q "select booking_id from payments where id = '$OY'")
prefund "$OREF" RF-15 >/dev/null
q "alter table bookings disable trigger user; update bookings set start_at = start_at - interval '10 days', end_at = end_at - interval '10 days' where id = '$OB'; alter table bookings enable trigger user;
   update fee_charges set refund_due_at = refund_due_at - interval '10 days', received_at = received_at - interval '10 days' where id = '$OC'" >/dev/null
w=$(PSQL="$PSQL" DB=$DB bash supabase/tools/finance_check.sh 2>/dev/null | grep -c "^FC06 *warning *$OC")
r=$(record_refund "$OC" RF-15)
expect "S15 a refund confirmed ten days late (after the court time): flagged as late until recorded, then recorded once" "$w $r $(q "select disposition from fee_charges where id = '$OC'")" "1 refunded refunded"
audit S15

# ================================================================== S16 lost refund responses
NC=$(q "select id from fee_charges where disposition = 'refund_due' and collected order by received_at limit 1")
prefund "$(q "select provider_ref from fee_charges where id = '$NC'")" RF-16 >/dev/null
record_refund "$NC" RF-16 >/dev/null; r=$(record_refund "$NC" RF-16)
expect "S16 the recording committed but its answer was lost: the retry says already_refunded; one refund" "$r $(q "select count(*) from fee_charges where refund_reference = 'RF-16'")" "already_refunded 1"
audit S16

# ================================================================== S17 refund retry
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; rl=$(as "$P" "select release_hold('$B')"); G=$(pay "$A"); verify "$A" >/dev/null
RC=$(chargeid "$G")
# first provider refund failed (nothing paid back, nothing recorded); the retry succeeds under a new reference
r=$(prefund "$G" RF-17-B >/dev/null; record_refund "$RC" RF-17-B)
expect "S17 a failed refund retried under a new reference: recorded once, with the reference that succeeded" "$r $(q "select refund_reference from fee_charges where id = '$RC'")" "refunded RF-17-B"
audit S17

# ================================================================== S18 account deletion with an outstanding payment
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"
d1=$(as "$P" "select request_account_deletion('web')->>'status'"); d2=$(sv "select delete_account_data('$P')->>'bookings_cancelled'")
pay "$A" >/dev/null; r=$(verify "$A"); s=$(as "$P" "select attempt_id from start_payment_attempt('$Y', gen_random_uuid())")
expect "S18 account closed with a payment open; the money arrives afterwards: owed back, booking not revived, no new attempt" \
  "$d2 $r $(bstat "$B") $(charges "$Y") ${s:0:14}" "1 late cancelled refund_due:not_confirmed ERR account_cl"
audit S18

# ================================================================== S19 account deletion with an outstanding refund
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; rl=$(as "$P" "select release_hold('$B')"); G=$(pay "$A"); verify "$A" >/dev/null
RC=$(chargeid "$G")
as "$P" "select request_account_deletion('web')" >/dev/null; sv "select delete_account_data('$P')" >/dev/null
expect "S19a account deleted while a fee is owed back: the charge stays owed back and in the admin's queue" \
  "$(q "select disposition from fee_charges where id = '$RC'") $(as "$ADMIN" "select count(*) from fee_refunds_due() where charge_id = '$RC'")" "refund_due 1"
prefund "$G" RF-19 >/dev/null; r=$(record_refund "$RC" RF-19)
expect "S19b the refund is recorded after the deletion" "$r" "refunded"
audit S19

# ================================================================== S20 concurrent refund recording
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; rl=$(as "$P" "select release_hold('$B')"); G=$(pay "$A"); verify "$A" >/dev/null
RC=$(chargeid "$G"); prefund "$G" RF-20 >/dev/null
rm -f /tmp/paysim_f_*; for i in 1 2 3 4 5 6 7 8; do (record_refund "$RC" RF-20 > /tmp/paysim_f_$i) & done; wait
expect "S20 the same refund recorded eight times at once (two admins, retries): one refund, the rest already_refunded" \
  "$(cat /tmp/paysim_f_* | grep -c '^refunded$') $(cat /tmp/paysim_f_* | grep -c '^already_refunded$') $(q "select refund_reference from fee_charges where id = '$RC'")" "1 7 RF-20"
audit S20

# ================================================================== S21–S23 money the provider took that was not asked for
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null; verify "$A" >/dev/null
G2=$(pay "$A"); r=$(sv "select paysim.reconcile()" | tr ',' '\n' | grep "^$G2=")
expect "S21 the provider charged the same attempt twice: the second is an extra charge owed back; booking untouched" "$r $(charges "$Y") $(bstat "$B")" "$G2=extra_charge kept,refund_due:extra_charge confirmed"
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" 3 >/dev/null; r=$(verify "$A")
expect "S22a the provider took a different amount: owed back, booking not confirmed" "$r $(bstat "$B") $(charges "$Y")" "wrong_amount pending refund_due:wrong_amount"
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" 1 LBP >/dev/null; r=$(verify "$A")
expect "S22b the provider took another currency: owed back, booking not confirmed" "$r $(bstat "$B") $(charges "$Y")" "wrong_currency pending refund_due:wrong_currency"
q "insert into paysim.charges (ref, attempt, amount, currency) values ('G-FOREIGN-1', 'not-ours', 1, 'USD')" >/dev/null
r=$(sv "select paysim.reconcile()" | tr ',' '\n' | grep "^G-FOREIGN-1=")
expect "S23 a charge with a reference that is not ours: recorded as unmatched, owed back" "$r $(q "select disposition || ':' || reason from fee_charges where provider_ref = 'G-FOREIGN-1'")" "G-FOREIGN-1=unmatched refund_due:unmatched"
audit S23

# ================================================================== S24 hold expired with the provider never told (start lost)
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y")     # never reached the provider
r1=$(verify "$A"); age "40 minutes"; r2=$(sv "select record_attempt_result('$A', 'unknown_timeout')")
expect "S24 a start the provider never received: pending while unknown, then closed by CourtBook's own timeout; no money" "$r1 $r2 $(astat "$A") $(charges "$Y")" "pending unknown_timeout expired "
audit S24

# ================================================================== S25–S28 a new reservation while a payment is unresolved
# 0132 (WS1, rule P): while this player has an online payment attempt whose outcome is not known — starting or open, or
# closed by CourtBook's own timeout before the provider answered — and it is younger than the uncertainty window
# (24 h, D1), no new hold that needs an online payment and no new attempt starts ('other_payment_unresolved').
# Pay-at-club bookings are never refused. After the window the player is free again; the old attempt stays unresolved,
# is still asked about, and its money (if any) is still recorded and owed back. (Before 0132 these scenarios asserted
# the opposite rule — a new reservation allowed at once — which CONTROL=pre0132 restores to prove they see it.)
uncertain() {   # player court → "booking payment attempt key": a hold whose attempt reached the provider, then closed unknown
  local b y k a; read -r b y < <(hold "$1" "$2" "${3:-3}" "${4:-10:00}"); k=$(q "select gen_random_uuid()"); a=$(start "$1" "$y" "$k"); recv "$a"
  q "update bookings set hold_expires_at = now() - interval '1 minute' where id = '$b';
     update payment_attempts set hold_deadline = now() - interval '1 minute', created_at = now() - interval '40 minutes' where id = '$a'" >/dev/null
  sv "select record_attempt_result('$a', 'unknown_timeout')" >/dev/null
  echo "$b $y $a $k"; }
tryhold() { as "$1" "select booking_id from t_hold_slot('$CLUB', '$2', $(at "${3:-3}" "${4:-10:00}"), $(at "${3:-3}" "${4:-10:00}") + interval '1 hour', gen_random_uuid())"; }
state() { as "$1" "select (my_payment_state(${2:+'$2'}))->>'state'"; }
DESKC=$(q "select id from courts where name = 'Other 1'")
desk() { local b; b=$(as "$1" "select booking_id from t_book_at_desk('$DESKC', $(at "${2:-3}" "${3:-10:00}"), $(at "${2:-3}" "${3:-10:00}") + interval '1 hour', gen_random_uuid())")
         [ "${b:0:3}" = ERR ] && echo "$b" || bstat "$b"; }
mine() { q "select count(*) from bookings where player_id = '$1'"; }
outside() { q "update payment_attempts set created_at = created_at - interval '25 hours' where id = '$1'" >/dev/null; }   # past the window

nextp; P=$R; nextc; C=$R; read -r B1 Y1 A1 K1 < <(uncertain "$P" "$C")
expect "S25a hold over, attempt closed by CourtBook's timeout: still UNRESOLVED (no provider answer), nothing owed yet; the server says so" \
  "$(bstat "$B1") $(astat "$A1") $(q "select end_reason || ':' || (provider_final_at is null) from payment_attempts where id = '$A1'") $(charges "$Y1")|$(state "$P")|$(as "$P" "select my_payment_state()->>'hold_ended'")" \
  "pending expired unknown_timeout:true |unresolved|true"
s1=$(start "$P" "$Y1" "$K1"); s2=$(start "$P" "$Y1")
expect "S25b the same payment cannot be tried again: the same request returns the closed attempt, a new one is refused; still one attempt" \
  "$s1 ${s2:0:16} $(q "select count(*) from payment_attempts where payment_id = '$Y1'")" "$A1 ERR hold_expired 1"
nextc; C2=$R; h=$(tryhold "$P" "$C2" 4 "16:00")
expect "S25c a new online-fee reservation is refused while the outcome is unknown; nothing is created, the first hold untouched" \
  "$h $(mine "$P") $(bstat "$B1")" "ERR other_payment_unresolved 1 pending"
expect "S25d paying at the club is never refused (a desk booking at another club)" "$(desk "$P")" "confirmed"
G1=$(pay "$A1"); r1=$(verify "$A1")
expect "S25e the first payment turns out to have gone through: recorded once, owed back, its booking ended, never revived; the player is free again" \
  "$r1 $(charges "$Y1") $(bstat "$B1") $(state "$P") $(q "select provider_final_at is not null from payment_attempts where id = '$A1'")" "late refund_due:not_confirmed expired clear t"
read -r B2 Y2 < <(hold "$P" "$C"); A2=$(start "$P" "$Y2"); recv "$A2"; pay "$A2" >/dev/null; r2=$(verify "$A2")
expect "S25f now a new hold is paid and confirmed; on the slot: one confirmed booking; the player's fees: one kept, one owed back" \
  "$r2 $(q "select count(*) from bookings where court_id = '$C' and status = 'confirmed'") $(q "select string_agg(c.disposition, ',' order by c.disposition) from fee_charges c join payments y on y.id = c.payment_id where y.profile_id = '$P'")" \
  "confirmed 1 kept,refund_due"
expect "S25g the first payment's money is in the admin's refund queue" "$(as "$ADMIN" "select count(*) from fee_refunds_due() where charge_id = '$(chargeid "$G1")'")" "1"
audit S25

# S26 the provider never answers: after the window the player may reserve and pay again; the old attempt is still
# asked about, and when its money appears it is owed back (never confirms the expired booking)
nextp; P=$R; nextc; C=$R; read -r B1 Y1 A1 K1 < <(uncertain "$P" "$C")
sw1=$(sv "select paysim.sweep()" ); outside "$A1"
expect "S26a still unknown after a sweep; past the window the player is no longer blocked; the attempt is still unresolved and still swept" \
  "$(state "$P") $(q "select provider_final_at is null from payment_attempts where id = '$A1'") $(sv "select count(*) from attempts_to_check('0 seconds', '1 hour', 200) where attempt_id = '$A1'")" "clear t 1"
read -r B2 Y2 < <(hold "$P" "$C"); A2=$(start "$P" "$Y2"); recv "$A2"; pay "$A2" >/dev/null; r2=$(verify "$A2")
G1=$(pay "$A1"); sw=$(sv "select paysim.sweep()")
expect "S26b new hold paid; the old attempt's money found by the sweep afterwards: owed back; the confirmed booking is the new one, once" \
  "$r2 $(bstat "$B2") $(bstat "$B1") $(charges "$Y1") $(charges "$Y2") $(q "select count(*) from bookings where court_id = '$C' and status = 'confirmed'")" \
  "confirmed confirmed expired refund_due:not_confirmed kept 1"
audit S26

# S27 the provider's success callback never comes: only its transaction report shows the charge (reconciliation)
nextp; P=$R; nextc; C=$R; read -r B1 Y1 A1 K1 < <(uncertain "$P" "$C"); outside "$A1"
read -r B2 Y2 < <(hold "$P" "$C"); A2=$(start "$P" "$Y2"); recv "$A2"; pay "$A2" >/dev/null; verify "$A2" >/dev/null
G1=$(pay "$A1"); r=$(sv "select paysim.reconcile()" | tr ',' '\n' | grep "^$G1=")
expect "S27 the first payment's charge found only in the provider's report: recorded, owed back, resolved; nothing else changes" \
  "${r#*=} $(charges "$Y1") $(bstat "$B1") $(bstat "$B2") $(q "select provider_final_at is not null from payment_attempts where id = '$A1'")" "late refund_due:not_confirmed expired confirmed t"
audit S27

# S28 an ACTIVE attempt (the payment page is open) blocks too, even after the player released its hold
nextp; P=$R; nextc; C=$R; nextc; C2=$R; read -r B1 Y1 < <(hold "$P" "$C"); A1=$(start "$P" "$Y1"); recv "$A1"
h1=$(tryhold "$P" "$C2" 4 "16:00"); st=$(as "$P" "select my_payment_state()->>'state' || ':' || (my_payment_state()->>'hold_ended')")
rl=$(as "$P" "select release_hold('$B1')"); h2=$(tryhold "$P" "$C2" 4 "16:00")
expect "S28a page open: another reservation refused (active, hold live); released, still refused (the page may still take money)" \
  "${h1} $st $rl ${h2} $(mine "$P")" "ERR other_payment_unresolved active:false released ERR other_payment_unresolved 1"
q "update paysim.received set state = 'failed' where attempt = '$A1'" >/dev/null; r1=$(verify "$A1")
read -r B3 Y3 < <(hold "$P" "$C2" 4 "16:00"); A3=$(start "$P" "$Y3"); recv "$A3"; pay "$A3" >/dev/null; r3=$(verify "$A3")
expect "S28b the provider then says failed: resolved, nothing taken or owed; the new reservation is made and paid" \
  "$r1 $(astat "$A1") $(charges "$Y1") $r3 $(bstat "$B3")" "failed failed  confirmed confirmed"
# another player is never affected (invariant 9)
nextp; Q=$R; nextc; C4=$R; read -r B4 Y4 < <(hold "$P" "$C4"); A4=$(start "$P" "$Y4"); recv "$A4"
sq=$(state "$Q"); read -r BQ YQ < <(hold "$Q" "$C2" 5 "12:00"); AQ=$(start "$Q" "$YQ"); recv "$AQ"; pay "$AQ" >/dev/null
expect "S28c one player's open payment does not block another player (P active; Q clear, reserves and pays)" "$(state "$P") $sq $(verify "$AQ")" "active clear confirmed"
q "update paysim.received set state = 'expired' where attempt = '$A4'" >/dev/null; verify "$A4" >/dev/null
audit S28

# S29 the reservation itself retried with its original token after the hold ended: the ended hold, never a second one
nextp; P=$R; nextc; C=$R; TK=$(q "select gen_random_uuid()")
B1=$(as "$P" "select booking_id from t_hold_slot('$CLUB', '$C', $(at 3 10:00), $(at 3 10:00) + interval '1 hour', '$TK')")
q "update bookings set hold_expires_at = now() - interval '1 minute' where id = '$B1'" >/dev/null
read -r B2 Y2 < <(hold "$(U 999)" "$C") 2>/dev/null; q "update bookings set status = 'expired' where id = '$B2'; update payments set status = 'expired' where id = '$Y2'" >/dev/null
r=$(as "$P" "select booking_id || ' ' || already from t_hold_slot('$CLUB', '$C', $(at 3 10:00), $(at 3 10:00) + interval '1 hour', '$TK')")
expect "S29 the same reservation token after its hold ended: the ended hold is returned (already), no new hold or payment" \
  "$r $(bstat "$B1") $(q "select count(*) from bookings where player_id = '$P'")" "$B1 true expired 1"
audit S29

# ================================================================== S30–S43 adversarial (campaign WS2, 0132)
# S30 the provider accepted the payment but the start's answer was lost: the attempt stays 'starting'; the sweep finds it
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null
expect "S30a answer lost after the provider took the money: still starting, unresolved, blocking" "$(astat "$A") $(state "$P")" "starting active"
sw=$(sv "select paysim.sweep()")
expect "S30b the sweep asks: confirmed once; resolved; the player is free" "$(bstat "$B") $(charges "$Y") $(state "$P")" "confirmed kept clear"
audit S30

# S31 the provider never received the start and never answers (no finality): pending, then CourtBook's timeout — still
# unresolved; the sweep keeps asking and rotates it (checks grow), never takes "unknown" as "failed"
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y")
age "40 minutes"; r1=$(sv "select record_attempt_result('$A', 'unknown_timeout')")
c0=$(q "select checks from payment_attempts where id = '$A'"); sv "select paysim.sweep()" >/dev/null; sv "select paysim.sweep()" >/dev/null
r2=$(sv "select record_attempt_result('$A', 'unknown_timeout')")
expect "S31a timeout recorded but unresolved; two sweeps and a second timeout change nothing but the check count" \
  "$r1 $r2 $(astat "$A") $(q "select (provider_final_at is null) || ':' || (checks - $c0) from payment_attempts where id = '$A'") $(charges "$Y")" \
  "unknown_timeout pending expired true:3 "
expect "S31b within the window the player is blocked, with the earlier booking named" "$(state "$P") $(as "$P" "select my_payment_state()->>'booking_id'")" "unresolved $B"
outside "$A"
fc=$(PSQL="$PSQL" DB=$DB bash supabase/tools/finance_check.sh 2>/dev/null | grep -c "^FC10 *warning *$A")
expect "S31c past the window: free again, and the finance check lists the attempt for reconciliation (FC10 warning)" "$(state "$P") $fc" "clear 1"
recv "$A"; q "update paysim.received set state = 'expired' where attempt = '$A'" >/dev/null; r3=$(verify "$A")
expect "S31d the provider finally answers 'expired': resolved, nothing taken (and nothing left for the finance check)" "$r3 $(q "select end_reason from payment_attempts where id = '$A'") $(charges "$Y")" "expired provider_expired "
audit S31

# S32 the club cancels the hold while the player is paying; the money arrives after: owed back, never revived
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"
cc=$(as "$(U 900)" "select club_cancel_booking('$B', true)"); pay "$A" >/dev/null; r=$(verify "$A")
expect "S32 the club cancelled the pending hold; the success arrives after: owed back, the booking stays cancelled" \
  "${cc:0:3} $r $(bstat "$B") $(charges "$Y")" "${cc:0:3} late cancelled refund_due:not_confirmed"
audit S32

# S33 two devices pay the same booking at the same moment with different request keys: one attempt
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C")
rm -f /tmp/paysim_d_*; for i in 1 2 3 4 5 6; do (start "$P" "$Y" > /tmp/paysim_d_$i) & done; wait
expect "S33 six devices start at once (six keys): exactly one attempt; the other five refused attempt_in_progress" \
  "$(q "select count(*) from payment_attempts where payment_id = '$Y'") $(cat /tmp/paysim_d_* | grep -c '^ERR attempt_in_progress')" "1 5"
A=$(q "select id from payment_attempts where payment_id = '$Y'"); recv "$A"; q "update paysim.received set state = 'expired' where attempt = '$A'" >/dev/null; verify "$A" >/dev/null
audit S33

# S34 one device starts paying a hold while another device reserves something else: never an attempt left on an
# expired hold next to a new hold (the per-player lock decides one way or the other); ten rounds
bad34=0
for i in 1 2 3 4 5 6 7 8 9 10; do
  nextp; P=$R; nextc; C=$R; nextc; C2=$R; read -r B Y < <(hold "$P" "$C")
  (start "$P" "$Y" > /tmp/paysim_s) & (tryhold "$P" "$C2" 4 "16:00" > /tmp/paysim_h) & wait
  s=$(cat /tmp/paysim_s); h=$(cat /tmp/paysim_h)
  case "$s|$h" in ERR*"|"ERR*) bad34=$((bad34+1));; esac
  if [ "${s:0:3}" != ERR ] && [ "${h:0:3}" != ERR ]; then bad34=$((bad34+1)); fi
  q "update paysim.received set state = 'failed' where attempt = '${s}'" >/dev/null 2>&1; [ "${s:0:3}" != ERR ] && { recv "$s"; q "update paysim.received set state = 'failed' where attempt = '$s'" >/dev/null; verify "$s" >/dev/null; }
done
expect "S34 a payment start and a new hold at the same moment, ten rounds: always exactly one of the two succeeds" "$bad34" "0"
audit S34

# S35 the same request key sent eight times at once (retries racing): one attempt, all eight get it
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); K=$(q "select gen_random_uuid()")
rm -f /tmp/paysim_k_*; for i in 1 2 3 4 5 6 7 8; do (start "$P" "$Y" "$K" > /tmp/paysim_k_$i) & done; wait
expect "S35 one key eight times at once: one attempt; every answer is that attempt" \
  "$(q "select count(*) from payment_attempts where payment_id = '$Y'") $(cat /tmp/paysim_k_* | sort -u | wc -l) $(cat /tmp/paysim_k_* | grep -c ERR)" "1 1 0"
A=$(q "select id from payment_attempts where payment_id = '$Y'"); recv "$A"; q "update paysim.received set state = 'expired' where attempt = '$A'" >/dev/null; verify "$A" >/dev/null
audit S35

# S36 the same payment retried while its earlier attempt is unresolved, the hold still live (Aux P-23): refused; the
# earlier attempt's delayed success then confirms the booking — one charge, never two
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C")
q "update bookings set hold_expires_at = now() + interval '2 hours' where id = '$B'" >/dev/null
A=$(start "$P" "$Y"); recv "$A"; sv "select record_attempt_result('$A', 'unknown_timeout')" >/dev/null
s=$(start "$P" "$Y"); st=$(as "$P" "select my_payment_state('$Y')->>'state'")
expect "S36a a second attempt for the same payment while the first is unresolved: refused, no second attempt row; the server says unresolved" \
  "$s $(q "select count(*) from payment_attempts where payment_id = '$Y'") $st" "ERR other_payment_unresolved 1 unresolved"
pay "$A" >/dev/null; r=$(verify "$A")
expect "S36b the first attempt's delayed success, the hold still live and within its deadline: the booking is confirmed, one kept charge" \
  "$r $(bstat "$B") $(pstat "$Y") $(charges "$Y") $(astat "$A")" "confirmed confirmed paid kept succeeded:confirmed"
audit S36

# S37 the provider's report conflicts with our record of a charge (another amount for the same reference): refused by
# name, nothing changed; the provider-ledger auditor reports the disagreement (PV1)
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; G=$(pay "$A"); verify "$A" >/dev/null
q "update paysim.charges set amount = 2 where ref = '$G'" >/dev/null
r=$(sv "select paysim.reconcile()" | tr ',' '\n' | grep "^$G=")
pv=$($PSQL -X -q -At -F'|' -d $DB -v strict=0 -f $T/provider_audit.sql 2>/dev/null | grep -c "^PV1|error|$G|")
expect "S37 provider report says 2.00 where we recorded 1.00: charge_evidence_conflict, our record unchanged, the auditor flags it" \
  "$r $(charges "$Y") $(q "select amount from fee_charges where provider_ref = '$G'") $pv" "$G=ERR charge_evidence_conflict kept 1.00 1"
q "update paysim.charges set amount = 1 where ref = '$G'" >/dev/null
audit S37

# S38 the worker dies after asking the provider but before committing: nothing recorded; the next run records once
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null
printf '%s\n' "begin;" "set local role service_role;" "select paysim.verify('$A');" "rollback;" | $PSQL -d $DB -X -q -At >/dev/null 2>&1
mid="$(bstat "$B") $(charges "$Y") $(astat "$A")"
sv "select paysim.sweep()" >/dev/null; sv "select paysim.sweep()" >/dev/null
expect "S38 crash before commit: nothing recorded; two later sweeps record it exactly once" "$mid | $(bstat "$B") $(charges "$Y")" "pending  starting | confirmed kept"
audit S38

# S39 a provider outage of several days: the sweep cannot ask; nothing is inferred; the player is blocked only within the
# window; when the provider is back the charge it took before the outage is recorded and owed back
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"; pay "$A" >/dev/null
q "insert into paysim.down default values" >/dev/null
o1=$(sv "select paysim.sweep()" | tr ',' '\n' | grep -c "provider_unavailable"); st1=$(state "$P")
q "update bookings set hold_expires_at = hold_expires_at - interval '3 days' where id = '$B';
   update payment_attempts set created_at = created_at - interval '3 days', hold_deadline = hold_deadline - interval '3 days' where id = '$A'" >/dev/null   # only this scenario's
o2=$(sv "select paysim.sweep()" | tr ',' '\n' | grep -c "provider_unavailable"); st2=$(state "$P")
expect "S39a outage: every question fails, nothing recorded; blocked at first, free after three days; the attempt still open" \
  "$([ "$o1" -ge 1 ] && echo y) $st1 $([ "$o2" -ge 1 ] && echo y) $st2 $(astat "$A") $(charges "$Y")" "y active y clear starting "
q "delete from paysim.down" >/dev/null; sv "select paysim.sweep()" >/dev/null
expect "S39b provider back: the money it took is recorded once and owed back; the long-expired hold is ended, not confirmed" \
  "$(astat "$A") $(charges "$Y") $(bstat "$B")" "succeeded:late refund_due:not_confirmed expired"
audit S39

# S40 a timed-out (unresolved) attempt's success with the wrong amount: owed back as wrong_amount, resolved
nextp; P=$R; nextc; C=$R; read -r B1 Y1 A1 K1 < <(uncertain "$P" "$C"); pay "$A1" 3 >/dev/null; r=$(verify "$A1")
expect "S40 wrong amount after CourtBook's timeout: owed back (wrong_amount), resolved, the player free" "$r $(charges "$Y1") $(state "$P")" "wrong_amount refund_due:wrong_amount clear"
audit S40

# S41 the provider says failed after CourtBook's timeout (resolved, nothing taken), then takes the money anyway
nextp; P=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); q "update bookings set hold_expires_at = now() + interval '2 hours' where id = '$B'" >/dev/null
A=$(start "$P" "$Y"); recv "$A"; sv "select record_attempt_result('$A', 'unknown_timeout')" >/dev/null
q "update paysim.received set state = 'failed' where attempt = '$A'" >/dev/null; r1=$(verify "$A")
nf=$(q "select end_reason || ':' || (provider_final_at is not null) from payment_attempts where id = '$A'")
pay "$A" >/dev/null; r2=$(sv "select record_attempt_result('$A', 'succeeded', (select ref from paysim.charges where attempt = '$A' limit 1), 1, 'USD')")
expect "S41 timeout → provider 'failed' (resolved, provider_failed) → its success later: recorded and owed back; the hold is left to its deadline" \
  "$r1 $nf $r2 $(charges "$Y") $(bstat "$B")" "failed provider_failed:true late refund_due:not_confirmed pending"
audit S41

# S42 the server's answer is the player's own: anonymous refused; another player's payment never shown
nextp; P=$R; nextp; Q=$R; nextc; C=$R; read -r B Y < <(hold "$P" "$C"); A=$(start "$P" "$Y"); recv "$A"
an=$(q "set local role anon; select my_payment_state()"); un=$(q "set local role authenticated; select my_payment_state()")
pq=$(as "$Q" "select my_payment_state('$Y')->>'state'"); di=$(as "$P" "select payment_state_for('$Q')")
expect "S42 anonymous: refused; signed-out authenticated: not_authenticated; another player: clear; the helper is not callable" \
  "${an:0:28}|$un|$pq|${di:0:28}" "ERR permission denied for fu|ERR not_authenticated|clear|ERR permission denied for fu"
q "update paysim.received set state = 'expired' where attempt = '$A'" >/dev/null; verify "$A" >/dev/null
audit S42

# S43 pay at the club during uncertainty, both ways: a $0-fee online-mode club and a desk club
nextp; P=$R; nextc; C=$R; read -r B1 Y1 A1 K1 < <(uncertain "$P" "$C")
q "update clubs set payment_mode = 'fee_online', service_fee_usd = 0, is_demo = true where id = (select club_id from courts where id = '$DESKC')" >/dev/null
z=$(as "$P" "select booking_id from t_hold_slot((select club_id from courts where id = '$DESKC'), '$DESKC', $(at 6 12:00), $(at 6 12:00) + interval '1 hour', gen_random_uuid())")
[ "${z:0:3}" = ERR ] || z=$(bstat "$z")
q "update clubs set payment_mode = 'at_desk', service_fee_usd = 1, is_demo = false where id = (select club_id from courts where id = '$DESKC')" >/dev/null
expect "S43 while unresolved: a \$0-fee booking (pay at the club) is made; the unresolved attempt is untouched" \
  "$z $(state "$P") $(astat "$A1")" "confirmed unresolved expired"
q "update paysim.received set state = 'expired' where attempt = '$A1'" >/dev/null; verify "$A1" >/dev/null
audit S43

# ================================================================== S44 pay at reception (WS11): MatchSlot moves no money
# A desk club books at the accepted price (reserve_quoted); the price is frozen on the booking; a later price change does
# not touch it; a player's cancellation and a club's cancellation leave no payment, attempt, charge or refund obligation
# in MatchSlot (the club settles at its desk). The auditors see nothing to reconcile.
nextp; P=$R; n0=$(q "select (select count(*) from payments) || '/' || (select count(*) from payment_attempts) || '/' || (select count(*) from fee_charges)")
qt=$(as "$P" "select booking_quote('$DESKC', $(at 9 10:00), $(at 9 11:00))::text")
r=$(as "$P" "select reserve_quoted('$DESKC', $(at 9 10:00), $(at 9 11:00), gen_random_uuid(), '$qt'::jsonb)->>'booking_id'")
pr=$(q "select price_usd from bookings where id = '$r'")
q "update price_rules set price_usd = price_usd + 15 where court_id = '$DESKC'" >/dev/null
q "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select club_id, id, 127, '00:00', '23:59', 40, 'sim44' from courts where id = '$DESKC' and not exists (select 1 from price_rules where court_id = '$DESKC')" >/dev/null
pr2=$(q "select price_usd from bookings where id = '$r'")
cb=$(as "$P" "select cancel_booking('$r')::text")
r2=$(as "$P" "select reserve_quoted('$DESKC', $(at 9 12:00), $(at 9 13:00), gen_random_uuid(), (select booking_quote('$DESKC', $(at 9 12:00), $(at 9 13:00))))->>'booking_id'")
q "insert into club_staff (club_id, profile_id) select club_id, '$(U 900)' from courts where id = '$DESKC' on conflict do nothing" >/dev/null
cc=$(as "$(U 900)" "select club_cancel_booking('$r2', true)::text")
n1=$(q "select (select count(*) from payments) || '/' || (select count(*) from payment_attempts) || '/' || (select count(*) from fee_charges)")
expect "S44 pay at reception: booked at the accepted price, price frozen after a price change, player and club cancellations: no money record anywhere" \
  "$([ -n "$r" ] && echo booked) $([ "$pr" = "$pr2" ] && echo frozen) $(q "select status from bookings where id = '$r'") $(q "select status from bookings where id = '$r2'") $([ "$n0" = "$n1" ] && echo no-money-rows)" \
  "booked frozen cancelled cancelled no-money-rows"
audit S44

# ================================================================== settle everything, then the strict audit
sv "select paysim.sweep()" >/dev/null; sv "select paysim.reconcile()" >/dev/null
audit "SETTLED" 1
pv5=$($PSQL -X -q -At -F'|' -d $DB -v strict=1 -f $T/provider_audit.sql 2>/dev/null | grep -c '^PV5')
expect "SETTLED every refund the provider paid is recorded (none waiting for the admin)" "$pv5" "0"

# ================================================================== the auditors see a provider double refund
q "insert into paysim.refunds (ref, charge_ref, amount) select 'RF-DOUBLE', charge_ref, amount from paysim.refunds where ref = 'RF-12'" >/dev/null
d=$($PSQL -X -q -At -F'|' -d $DB -v strict=1 -f $T/provider_audit.sql 2>/dev/null | cut -d'|' -f1 | sort -u | tr '\n' ' ')
expect "AUD the provider paying one charge back twice is caught (PV3) and the unrecorded money shows (PV5)" "$d" "PV3 PV5 "
q "delete from paysim.refunds where ref = 'RF-DOUBLE'" >/dev/null

echo; [ $status = 0 ] && echo "PAYMENT SIMULATOR: PASS" || echo "PAYMENT SIMULATOR: FAIL"
exit $status
