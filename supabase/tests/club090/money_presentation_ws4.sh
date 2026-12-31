#!/usr/bin/env bash
# WS4 (14 Dec): the money page shows two "owed" amounts from two database answers. This suite proves what each one is,
# against the per-booking figures (booking_money via club_money_day), so the website's words can say it exactly:
#   M1 the day card (club_period_report.outstanding_cents) = Σ outstanding of the day's COMPLETED bookings
#      (played, no-show, late-cancelled) — upcoming bookings are not in it;
#   M2 the list (club_money_day rows with outstanding > 0) contains upcoming bookings too ("to collect");
#   M3 the overview figure (club_overview money.outstanding_today_cents) = Σ outstanding of played + no-show only
#      (late cancellations are not in it);
#   M4 Earned + reserved_future = Σ price of completed + upcoming; cash and card are after voids.
# Its own club and bookings around now(), compared over yesterday–tomorrow (so a run near midnight is still exact).
# Scratch copy of club090 (final stage). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/money_presentation_ws4.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_money_ws4
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
OWN=c9000000-0000-4000-8000-00000000a001
Z=c9000000-0000-4000-8000-0000000c00f4; K=c9000000-0000-4000-8000-0000000d0f41
q "insert into clubs (id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, is_demo, payment_mode, active)
   values ('$Z', 'zz money ws4', 'zz-money-ws4', 'Asia/Beirut', 30, 6, '00:00', '24:00', 30, 180, true, 'at_desk', true);
   insert into courts (id, club_id, name, sport, surface, sort) values ('$K', '$Z', 'Z1', 'padel', 'turf', 1);
   insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) values ('$Z', 127, '00:00', '23:59:59', 10);
   insert into club_staff (club_id, profile_id, role) values ('$Z', '$OWN', 'owner')" >/dev/null
B() { echo "c9000000-0000-4000-8000-00000000f4$1"; }
# completed: played and part-paid (20, 5 paid), no-show unpaid (10), late-cancelled unpaid (10, cancelled 1 h before);
# not owed: cancelled early (10); upcoming: unpaid (20) and part-paid (10, 4 paid)
q "set session_replication_role = replica;
   insert into bookings (id, club_id, court_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd) values
   ('$(B 01)', '$Z', '$K', 'Played', now() - interval '3 hours', now() - interval '2 hours', 'confirmed', 'staff', '$OWN', 20, 0),
   ('$(B 02)', '$Z', '$K', 'No-show', now() - interval '5 hours', now() - interval '4 hours', 'no_show', 'staff', '$OWN', 10, 0),
   ('$(B 03)', '$Z', '$K', 'Late cancel', now() - interval '90 minutes', now() - interval '60 minutes', 'cancelled', 'staff', '$OWN', 10, 0),
   ('$(B 04)', '$Z', '$K', 'Early cancel', now() - interval '7 hours', now() - interval '6 hours', 'cancelled', 'staff', '$OWN', 10, 0),
   ('$(B 05)', '$Z', '$K', 'Upcoming', now() + interval '2 hours', now() + interval '3 hours', 'confirmed', 'staff', '$OWN', 20, 0),
   ('$(B 06)', '$Z', '$K', 'Upcoming paid part', now() + interval '4 hours', now() + interval '5 hours', 'confirmed', 'staff', '$OWN', 10, 0);
   update bookings set cancelled_cause = 'player', cancelled_at = start_at - interval '1 hour', cancel_owes = true where id = '$(B 03)';   -- as the cancellation path records it (S2b)
   update bookings set cancelled_cause = 'player', cancelled_at = start_at - interval '2 days', cancel_owes = false where id = '$(B 04)'" >/dev/null
as $OWN "select open_cash_session('$Z', 0)" >/dev/null
pay() { local o v; o=$(q "select outstanding_cents from booking_money('$1')"); v=$(q "select count(*) from club_ledger where booking_id = '$1'")
        as $OWN "select entry_id from record_reception_payment('$1', $2, '$3', gen_random_uuid(), $o, $v)" >/dev/null; }
pay $(B 01) 500 cash; pay $(B 06) 400 card
# a correction: 300 cash recorded on the played booking and voided
pay $(B 01) 300 cash; E=$(q "select id from club_ledger where booking_id = '$(B 01)' and kind = 'payment' and amount_cents = 300")
as $OWN "select void_reception_payment($E, 'typed the wrong amount', gen_random_uuid())" >/dev/null
DAYS="select ((now() at time zone 'Asia/Beirut')::date + d) dy from generate_series(-1, 1) d"
card=$(as $OWN "select sum(outstanding_cents) from ($DAYS) x cross join lateral club_period_report('$Z', x.dy, x.dy)")
rows_done=$(as $OWN "select coalesce(sum(m.outstanding_cents), 0) from ($DAYS) x cross join lateral club_money_day('$Z', x.dy) m where not (m.status = 'confirmed' and not m.played)")
rows_up=$(as $OWN "select coalesce(sum(m.outstanding_cents), 0) from ($DAYS) x cross join lateral club_money_day('$Z', x.dy) m where m.status = 'confirmed' and not m.played")
chk "M1 the day card = Σ outstanding of completed bookings (played 1500 + no-show 1000 + late cancel 1000 = 3500), from the per-booking figures" "$card/$rows_done" "3500/3500"
chk "M2 upcoming bookings are in the list only ('to collect' 2000 + 600 = 2600), never in the card" "$rows_up" "2600"
chk "M2b the early cancellation owes nothing and is not listed as owing" "$(as $OWN "select count(*) from ($DAYS) x cross join lateral club_money_day('$Z', x.dy) m where m.booking_id = '$(B 04)' and m.outstanding_cents > 0")" "0"
ov=$(as $OWN "select coalesce(sum((club_overview('$Z', x.dy)->'money'->>'outstanding_today_cents')::bigint), 0) from ($DAYS) x")
chk "M3 the overview figure = played + no-show only (1500 + 1000 = 2500): late cancellations are not in it" "$ov" "2500"
ear=$(as $OWN "select sum(earned_cents) || '/' || sum(reserved_future_cents) from ($DAYS) x cross join lateral club_period_report('$Z', x.dy, x.dy)")
chk "M4 earned = completed prices (2000 + 1000 + 1000 = 4000); upcoming value separate (2000 + 1000 = 3000)" "$ear" "4000/3000"
cc=$(as $OWN "select sum(cash_received_cents) || '/' || sum(card_received_cents) from ($DAYS) x cross join lateral club_period_report('$Z', x.dy, x.dy)")
chk "M4b cash and card after the void: cash 500 (800 − 300), card 400" "$cc" "500/400"
chk "M4c the voided 300 stays in the history (payment and its void, both kept)" "$(q "select count(*) from club_ledger where booking_id = '$(B 01)' and amount_cents in (300, -300)")" "2"
echo
echo "MONEY PRESENTATION (WS4): $((n - f)) of $n checks passed"
[ $f -eq 0 ] && echo "MONEY PRESENTATION: PASS" || { echo "MONEY PRESENTATION: FAIL"; exit 1; }
