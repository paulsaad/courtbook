#!/usr/bin/env bash
# WS15 (11 Dec): booking money against HAND-CALCULATED figures. Every expected value below is a literal worked out on paper
# from the rule in 0141 (due = price + price changes when chargeable; outstanding = max(due − (paid − refunded) − waived −
# adjusted, 0); refund due = max(min(−that, paid − refunded), 0)), never computed by the database. Each step goes through
# the real operation (desk, owner, shortening, rescheduling, cancellation). Scratch copy of club090, its own temporary club
# in the fixed-offset zone where "now" is near local noon, so late and early cancellations are deterministic at any hour.
# LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/money_examples.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_money_ex
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^SET$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
# CONTROL=nowaiver: booking_money forgets waivers in the balance → S1e and later fail
if [ "${CONTROL:-}" = nowaiver ]; then
  def=$($PSQL -X -At -d $T -c "select pg_get_functiondef('booking_money'::regproc)"); mut=${def//" - n.waived - n.adjusted"/" - n.adjusted"}
  [ "$mut" != "$def" ] || { echo "control not installed"; exit 2; }; printf '%s\n' "$mut" | $PSQL -X -q -d $T -v ON_ERROR_STOP=1 >/dev/null && echo "CONTROL nowaiver installed"
fi
OWN=c9000000-0000-4000-8000-00000000a001; REC=c9000000-0000-4000-8000-00000000a003; PLY=c9000000-0000-4000-8000-00000000a006
# the temporary club: whole-hour zone where now is 11:30–12:30 local; 08:00–23:00; 30-minute grid; cut-off 6 h
TZ_=$(q "select case when o = 0 then 'Etc/GMT' when o > 0 then 'Etc/GMT-' || o else 'Etc/GMT+' || (-o) end from (select round(12 - (extract(hour from now() at time zone 'UTC') + extract(minute from now() at time zone 'UTC') / 60.0))::int o) x")
q "insert into clubs (name, slug, active, is_demo, payment_mode, timezone, open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, cancel_cutoff_hours, booking_window_days, contact_phone)
   values ('Money Examples', 'zz-money', true, false, 'at_desk', '$TZ_', '08:00', '23:00', 30, 60, 180, 6, 14, '+96170000999')" >/dev/null
CL=$(q "select id from clubs where slug = 'zz-money'")
q "insert into courts (club_id, name, sport, sort) values ('$CL', 'A', 'padel', 1), ('$CL', 'B', 'padel', 2);
   insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
     select '$CL', id, 127, '00:00', '23:59', case name when 'A' then 20 else 30 end, name from courts where club_id = '$CL';
   insert into club_staff (club_id, profile_id, role) values ('$CL', '$OWN', 'owner'), ('$CL', '$REC', 'receptionist')" >/dev/null
CA=$(q "select id from courts where club_id = '$CL' and name = 'A'"); CB=$(q "select id from courts where club_id = '$CL' and name = 'B'")
at() { echo "((((now() at time zone '$TZ_')::date + $1) + time '$2') at time zone '$TZ_')"; }
m() { q "select concat_ws(' ', due_cents, paid_cents, refunded_cents, waived_cents, adjusted_cents, outstanding_cents, refund_due_cents) from booking_money('$1')"; }
rev() { q "select count(*) from club_ledger where booking_id = '$1'"; }
owe() { q "select outstanding_cents from booking_money('$1')"; }
pay() { as $REC "select entry_id from record_reception_payment('$1', $2, '$3', gen_random_uuid(), $(owe $1), $(rev $1))"; }
own() { as $OWN "select owner_money_entry('$1', '$2', $3, ${4:-null}, '$5', gen_random_uuid(), null)"; }
as $REC "select open_cash_session('$CL', 0)" >/dev/null
echo "   (figures: due paid refunded waived adjusted outstanding refund_due, in cents; club zone $TZ_)"

echo "== S1 a two-hour walk-in at \$20/h, every kind of money movement, then shortened"
B=$(as $REC "select staff_book('$CL', '$CA', $(at 0 16:00), $(at 0 18:00), 'Walk-in M1', null)")
chk "S1a booked 2 h × \$20: due 4000, nothing paid, 4000 outstanding"                 "$(m $B)" "4000 0 0 0 0 4000 0"
E1=$(pay $B 1500 cash)
chk "S1b cash 15.00: paid 1500, outstanding 4000 − 1500 = 2500"                        "$(m $B)" "4000 1500 0 0 0 2500 0"
pay $B 1000 card >/dev/null
chk "S1c card 10.00: paid 2500, outstanding 1500"                                     "$(m $B)" "4000 2500 0 0 0 1500 0"
as $REC "select void_reception_payment($E1, 'wrong booking', gen_random_uuid())" >/dev/null
chk "S1d the cash 15.00 voided: paid 2500 − 1500 = 1000, outstanding 3000"            "$(m $B)" "4000 1000 0 0 0 3000 0"
own $B waiver 500 null "regular player" >/dev/null
chk "S1e owner waives 5.00: outstanding 3000 − 500 = 2500"                            "$(m $B)" "4000 1000 0 500 0 2500 0"
own $B adjustment 300 null "light broken 20 minutes" >/dev/null
chk "S1f owner credits 3.00: outstanding 2500 − 300 = 2200"                           "$(m $B)" "4000 1000 0 500 300 2200 0"
P1=$(as $REC "select (quote_move('$B', '$CA', $(at 0 16:00), $(at 0 17:00))->>'new')")
chk "S1g the desk is quoted 20.00 for one hour"                                       "$P1" "20.00"
as $REC "select shorten_booking('$B', $(at 0 16:00), $(at 0 17:00), $P1, $(at 0 16:00), $(at 0 18:00), gen_random_uuid())" >/dev/null
chk "S1h shortened to 1 h: due 2000; outstanding 2000 − 1000 − 500 − 300 = 200; no refund, no new payment" "$(m $B)" "2000 1000 0 500 300 200 0"
pay $B 200 cash >/dev/null
chk "S1i cash 2.00 settles it: outstanding 0"                                         "$(m $B)" "2000 1200 0 500 300 0 0"

echo "== S2 paid, then the club cancels: owed back exactly what was kept"
B=$(as $REC "select staff_book('$CL', '$CA', $(at 0 19:00), $(at 0 20:00), 'Walk-in M2', null)")
pay $B 2000 cash >/dev/null
chk "S2a 1 h × \$20 paid in cash: outstanding 0"                                      "$(m $B)" "2000 2000 0 0 0 0 0"
as $REC "select club_cancel_booking('$B', true)" >/dev/null
chk "S2b the club cancels: nothing due; 2000 owed back"                              "$(m $B)" "0 2000 0 0 0 0 2000"
own $B refund 2000 "'card'" "club closed the court" >/dev/null
chk "S2c the owner refunds 20.00: refunded 2000, nothing owed either way"            "$(m $B)" "0 2000 2000 0 0 0 0"

echo "== S3 the player cancels: late (inside 6 h) is owed, early is not"
B=$(as $REC "select staff_book('$CL', '$CB', $(at 0 14:00), $(at 0 15:00), 'Late canceller', null)")
as $REC "select club_cancel_booking('$B', false)" >/dev/null
chk "S3a 1 h × \$30 cancelled by the player 2 h ahead (cut-off 6 h): 3000 owed"       "$(m $B)" "3000 0 0 0 0 3000 0"
B=$(as $REC "select staff_book('$CL', '$CB', $(at 3 10:00), $(at 3 11:00), 'Early canceller', null)")
as $REC "select club_cancel_booking('$B', false)" >/dev/null
chk "S3b the same three days ahead: nothing owed"                                    "$(m $B)" "0 0 0 0 0 0 0"
q "update clubs set cancel_cutoff_hours = 200 where id = '$CL'" >/dev/null
chk "S3c the club's cut-off changes afterwards: the early cancellation still owes nothing (decided when cancelled)" "$(m $B)" "0 0 0 0 0 0 0"
q "update clubs set cancel_cutoff_hours = 6 where id = '$CL'" >/dev/null

echo "== S4 a player booking, paid, rescheduled to a dearer court at the same length: the agreed price is kept (0.8.0 move rule), nothing paid is lost"
QT=$(as $PLY "select booking_quote('$CA', $(at 2 10:00), $(at 2 11:00))::text")
B=$(as $PLY "select reserve_quoted('$CA', $(at 2 10:00), $(at 2 11:00), gen_random_uuid(), '$QT'::jsonb)->>'booking_id'")
pay $B 2000 cash >/dev/null
chk "S4a 1 h × \$20 paid: outstanding 0"                                             "$(m $B)" "2000 2000 0 0 0 0 0"
NP=$(as $REC "select (quote_move('$B', '$CB', $(at 2 12:00), $(at 2 13:00))->>'new')")
chk "S4b court B costs \$30/h, but a player's booking moved at the same length keeps its agreed 20.00" "$NP" "20.00"
PR=$(as $REC "select propose_reschedule('$B', '$CB', $(at 2 12:00), $(at 2 13:00), $NP, '$CA', $(at 2 10:00), $(at 2 11:00), 120, gen_random_uuid())")
chk "S4c before acceptance nothing changes (the proposal is not money)"              "$(m $B)" "2000 2000 0 0 0 0 0"
AC=$(as $PLY "select accept_reschedule('$PR')::text")
chk "S4c2 the player accepts" "$(echo "$AC" | grep -c '"status": "accepted"')" "1"
chk "S4d accepted: due stays 2000; paid 2000; nothing owed either way"              "$(m $B)" "2000 2000 0 0 0 0 0"
chk "S4e the booking is on court B 12:00–13:00 and court A 10:00 is free again"      "$(q "select (select name from courts where id = court_id) || ' ' || to_char(start_at at time zone '$TZ_', 'HH24:MI') from bookings where id = '$B'") $(q "select count(*) from bookings where court_id = '$CA' and status = 'confirmed' and start_at = $(at 2 10:00)")" "B 12:00 0"

echo "== S6 a staff walk-in, half paid, moved by the desk to the dearer court: re-priced (walk-ins follow the court's price)"
B=$(as $REC "select staff_book('$CL', '$CA', $(at 1 10:00), $(at 1 11:00), 'Walk-in M6', null)")
pay $B 1000 card >/dev/null
chk "S6a 1 h × \$20, card 10.00: outstanding 1000"                                    "$(m $B)" "2000 1000 0 0 0 1000 0"
NP=$(as $REC "select (quote_move('$B', '$CB', $(at 1 10:00), $(at 1 11:00))->>'new')")
chk "S6b the desk is quoted 30.00 on court B"                                        "$NP" "30.00"
as $REC "select move_booking_priced('$B', '$CB', $(at 1 10:00), $(at 1 11:00), $NP, '$CA', $(at 1 10:00), $(at 1 11:00))" >/dev/null
chk "S6c moved: due 3000; outstanding 3000 − 1000 = 2000; the card 10.00 stays"       "$(m $B)" "3000 1000 0 0 0 2000 0"

echo "== S5 the ledger alone explains every figure (independent sum over this club)"
chk "S5 paid − refunded over the club's ledger = S1 1200 + S2 (2000 − 2000) + S4 2000 + S6 1000 = 4200" \
  "$(q "select sum(amount_cents) filter (where kind in ('payment', 'void')) - coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) from club_ledger where club_id = '$CL'")" "4200"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "MONEY EXAMPLES: PASS" || { echo "MONEY EXAMPLES: FAIL"; exit 1; }
