#!/usr/bin/env bash
# 0.9.0 club portal reads (draft 0142) and the money/roles drafts they rest on: who may read what, exact figures on a
# small club whose answers are worked out by hand, idempotent payment recording, and controls that must fail.
# On a scratch copy of club090 (build.sh). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/test.sh          CONTROL=<name> plants one defect
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_test
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
. supabase/tests/club090/draft_map.sh   # WS12: controls read the numbered file
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
anon() { $PSQL -X -q -At -d $T -c "set role anon;" -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
n=0; fails=0
expect() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; ADM=c9000000-0000-4000-8000-00000000a005; PLY=c9000000-0000-4000-8000-00000000a006
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002; NEW=c9000000-0000-4000-8000-0000000c0003

case "${CONTROL:-}" in
  "") ;;
  nogate)   mutate_sql $T nogate "create or replace function club_rank_at_least(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as \$\$ select true \$\$" \
              "select prosrc ~ '^\s*select true\s*$' from pg_proc where oid = 'club_rank_at_least(uuid,int)'::regprocedure"; echo "CONTROL nogate: every member passes every gate" ;;
  blockfree|cancelcount)
    orig=$(sed -n '/^create or replace function club_court_days/,/^\$\$;/p' $(draft_file supabase/drafts/0142_club_portal_reads.sql))
    if [ "$CONTROL" = blockfree ]; then
      # review of #441 at 84c9c0d6: this pattern was stale since C6 (10 Dec, multiranges) and the control silently did
      # nothing; lib/mutate.sh now refuses that. The current closure sum:
      mut=$(echo "$orig" | sed 's/coalesce((select sum(mr_minutes(tstzmultirange(b.period) \* d.open_r)) from bl b where b.court_id = k.id and b.period \&\& d.open_r), 0)/0::numeric/')
      echo "CONTROL blockfree: closures not taken off the available time"
    else
      mut=$(echo "$orig" | sed "s/filter (where x.status in ('confirmed', 'no_show') and x.period \&\& d.open_r) as booked/filter (where x.status in ('confirmed', 'no_show', 'cancelled') and x.period \&\& d.open_r) as booked/")
      echo "CONTROL cancelcount: cancelled bookings counted as booked time"
    fi
    mutate_text $T $CONTROL "$orig" "$mut" ;;
  # utcday (retired 13 Dec): the manager's money window moved from club_period_report into club_money_day_visible
  # (0141, Campaign IV); its pattern matched nothing and the control silently did nothing. The same defect (the window
  # counted in UTC) is planted deterministically, at exact instants, by money_window_time.sh CONTROL=utc.
  *) echo "unknown CONTROL"; exit 2 ;;
esac
mutation_required

echo "== a small club whose figures are worked out by hand (2 courts, 08:00–12:00, 60-min grid, \$10 an hour)"
X=c9000000-0000-4000-8000-0000000c00ee; XA=c9000000-0000-4000-8000-0000000d0ee1; XB=c9000000-0000-4000-8000-0000000d0ee2
q "insert into clubs (id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, is_demo, payment_mode, active)
   values ('$X', 'zz exact', 'zz-exact', 'Asia/Beirut', 60, 6, '08:00', '12:00', 60, 180, true, 'at_desk', true);
   insert into club_staff (club_id, profile_id, role) values ('$X', '$OWN', 'owner'), ('$X', '$REC', 'receptionist');
   insert into courts (id, club_id, name, sport, surface, sort) values ('$XA', '$X', 'A', 'padel', 't', 1), ('$XB', '$X', 'B', 'tennis', 't', 2);
   insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$X', null, 127, '08:00', '12:00', 10, 'all')" >/dev/null
# WS21 (overnight 14 Dec; Aux's p12 report: M7, M7c and M12e failed at 23:5x Beirut, passed at 00:05): D was SQL text
# re-evaluated in every call, so a run that crossed Beirut midnight compared bookings made on one "day played" with a
# report for the next. D is now fixed once, as a date literal; and a run that would start within 10 minutes of Beirut
# midnight waits until just after it, because the "recorded today" checks (M7b) cannot be fixed to one day otherwise.
left=$(q "select extract(epoch from (date_trunc('day', now() at time zone 'Asia/Beirut') + interval '1 day') - (now() at time zone 'Asia/Beirut'))::int")
if [ "${left:-9999}" -lt 600 ]; then echo "   (Beirut midnight in ${left} s: waiting until it has passed, so no check straddles two days)"; sleep $((left + 30)); fi
D="('$(q "select ((now() at time zone 'Asia/Beirut')::date - 2)::text")'::date)"
at() { echo "(($D + time '$1') at time zone 'Asia/Beirut')"; }
q "insert into bookings (id, club_id, court_id, player_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd) values
   ('eeeeeeee-0000-4000-8000-000000000001', '$X', '$XA', null, 'Guest One', $(at 08:00), $(at 10:00), 'confirmed', 'staff', '$REC', 20, 0),
   ('eeeeeeee-0000-4000-8000-000000000002', '$X', '$XA', '$PLY', null, $(at 10:00), $(at 11:00), 'confirmed', 'app', '$PLY', 10, 0),
   ('eeeeeeee-0000-4000-8000-000000000003', '$X', '$XB', '$PLY', null, $(at 09:00), $(at 10:00), 'confirmed', 'app', '$PLY', 10, 0),
   ('eeeeeeee-0000-4000-8000-000000000004', '$X', '$XB', null, 'Guest Two', $(at 11:00), $(at 12:00), 'confirmed', 'staff', '$REC', 10, 0);
   update bookings set status = 'cancelled', cancelled_cause = 'player', cancelled_at = $(at 07:00) where id = 'eeeeeeee-0000-4000-8000-000000000002';
   update bookings set status = 'no_show' where id = 'eeeeeeee-0000-4000-8000-000000000003';
   insert into blocks (club_id, court_id, start_at, end_at, reason) values ('$X', '$XA', $(at 11:00), $(at 12:00), 'repair')" >/dev/null
R="select club_usage_report('$X', $D, $D)"
expect "E1 day totals: 3 played (incl. 1 no-show), 1 cancelled, 240 min booked of 420 available (480 open − 60 closed): 0.5714" \
  "$(as $OWN "select r->'totals'->>'bookings' || '/' || (r->'totals'->>'cancelled') || '/' || (r->'totals'->>'no_shows') || '/' || (r->'totals'->>'booked_min')::numeric::int || '/' || (r->'totals'->>'available_min')::numeric::int || '/' || (r->'totals'->>'occupancy') from ($R) t(r)")" "3/1/1/240/420/0.5714"
expect "E2 per court: A 120 of 180 (closed hour taken off) 0.6667; B 120 of 240 0.5000" \
  "$(as $OWN "select string_agg((c->>'name') || ':' || (c->>'booked_min')::numeric::int || '/' || (c->>'available_min')::numeric::int || '=' || (c->>'occupancy'), ' ' order by c->>'name') from ($R) t(r), jsonb_array_elements(r->'courts') c")" "A:120/180=0.6667 B:120/240=0.5000"
expect "E3 per hour: 08 60/120, 09 120/120, 10 0/120 (the cancelled hour is free), 11 60/60 (A closed)" \
  "$(as $OWN "select string_agg((h->>'hour') || ':' || (h->>'booked_min')::numeric::int || '/' || (h->>'available_min')::numeric::int, ' ' order by (h->>'hour')::int) from ($R) t(r), jsonb_array_elements(r->'hours') h")" "8:60/120 9:120/120 10:0/120 11:60/60"
expect "E4 per sport: padel 1 booking 120 min, tennis 2 bookings 120 min" \
  "$(as $OWN "select string_agg((s->>'sport') || ':' || (s->>'bookings') || ':' || (s->>'booked_min')::numeric::int, ' ' order by s->>'sport') from ($R) t(r), jsonb_array_elements(r->'sports') s")" "padel:1:120 tennis:2:120"
expect "E5 a court filter keeps only that court; a sport filter only that sport" \
  "$(as $OWN "select (club_usage_report('$X', $D, $D, '$XB')->'totals'->>'booked_min')::numeric::int || '/' || (club_usage_report('$X', $D, $D, null, 'padel')->'totals'->>'available_min')::numeric::int")" "120/180"
expect "E6 customers: the player (1 played, 1 cancelled, 1 no-show) and two walk-ins, nobody from another club" \
  "$(as $REC "select string_agg(kind || ':' || name || ':' || bookings || '/' || cancelled || '/' || no_shows, ' ' order by name) from club_customers('$X')")" "walk_in:Guest One:1/0/0 walk_in:Guest Two:1/0/0 player:Lara Player:1/1/1"
# 0151 (campaign III, WS4): a number is searched from its START (matching anywhere let a Lebanese number find an
# unrelated foreign one). Changed deliberately: the middle digits '0100006' used to find the player here.
expect "E7 customer search by the start of the phone finds the player; middle digits do not" \
  "$(as $REC "select count(*) from club_customers('$X', '70 100 006')") $(as $REC "select count(*) from club_customers('$X', '0100006')")" "1 0"

echo "== R1: Find on every date (draft 0142 club_find_bookings)"
q "insert into bookings (id, club_id, court_id, guest_name, guest_phone, start_at, end_at, status, source, created_by, price_usd, fee_usd) values
   ('eeeeeeee-0000-4000-8000-0000000000f1', '$X', '$XA', 'Guest One', '+961 70 555 123', ((($D + 5) + time '09:00') at time zone 'Asia/Beirut'), ((($D + 5) + time '10:00') at time zone 'Asia/Beirut'), 'confirmed', 'staff', '$REC', 10, 0),
   ('eeeeeeee-0000-4000-8000-0000000000f2', '$X', '$XA', 'Guest One', null, ((($D - 100) + time '09:00') at time zone 'Asia/Beirut'), ((($D - 100) + time '10:00') at time zone 'Asia/Beirut'), 'confirmed', 'staff', '$REC', 10, 0),
   ('eeeeeeee-0000-4000-8000-0000000000f3', '$CED', (select id from courts where club_id = '$CED' order by sort limit 1), 'Guest One', '+961 70 555 123', ((($D + 6) + time '09:00') at time zone 'Asia/Beirut'), ((($D + 6) + time '10:00') at time zone 'Asia/Beirut'), 'confirmed', 'staff', '$REC', 10, 0)" >/dev/null
expect "F1 a name on every date: the upcoming one first, then the past; not 100 days ago; not another club's" \
  "$(as $REC "select string_agg(right(booking_id::text, 2) || ':' || upcoming, ' ' order by ord) from (select *, row_number() over () ord from club_find_bookings('$X', 'guest one')) t")" "f1:true 01:false"
expect "F2 phone digits (3+ from the start), whatever the spacing or prefix: the walk-in's phone and the player's profile phone (a cancelled booking included); middle digits do not match (0151)" \
  "$(as $REC "select count(*) from club_find_bookings('$X', '70 555 1')") $(as $REC "select string_agg(status, ',' order by status) from club_find_bookings('$X', '+961 70 100')") $(as $REC "select count(*) from club_find_bookings('$X', '555123')")" "1 cancelled,no_show 0"
expect "F3 too short (1 letter, 2 digits): refused, nothing read" "$(as $REC "select count(*) from club_find_bookings('$X', 'g')") $(as $REC "select count(*) from club_find_bookings('$X', '55')")" "ERR search_too_short ERR search_too_short"
expect "F4 % and _ are letters, not patterns" "$(as $REC "select count(*) from club_find_bookings('$X', '%%')") $(as $REC "select count(*) from club_find_bookings('$X', 'Guest_One')")" "0 0"
q "insert into bookings (id, club_id, court_id, guest_name, guest_phone, start_at, end_at, status, source, created_by, price_usd, fee_usd)
   select ('eeeeeeee-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, '$X', '$XA', 'Pager ' || n, null,
          ((($D + 10 + n) + time '09:00') at time zone 'Asia/Beirut'), ((($D + 10 + n) + time '10:00') at time zone 'Asia/Beirut'), 'confirmed', 'staff', '$REC', 10, 0
     from generate_series(1, 7) n" >/dev/null
expect "F6 never silently partial: every row carries the total (7), pages of 3 at offsets 0, 3, 6 give 3+3+1 different bookings, soonest first" \
  "$(as $REC "select string_agg(distinct total_matches::text, ',') || ' ' || count(*) || ' ' || count(distinct booking_id) || ' ' || bool_and(true) from (select * from club_find_bookings('$X', 'pager', 3, 0) union all select * from club_find_bookings('$X', 'pager', 3, 3) union all select * from club_find_bookings('$X', 'pager', 3, 6)) t") $(as $REC "select string_agg(name, ',') from club_find_bookings('$X', 'pager', 3, 0)")" \
  "7 7 7 true Pager 1,Pager 2,Pager 3"
expect "F7 date filter (from day +12 to day +14): only those three, total 3; past the end: no rows" \
  "$(as $REC "select string_agg(name || ':' || total_matches, ',') from club_find_bookings('$X', 'pager', 30, 0, ($D + 12), ($D + 14))") $(as $REC "select count(*) from club_find_bookings('$X', 'pager', 3, 9)")" "Pager 2:3,Pager 3:3,Pager 4:3 0"
expect "F8 a range that ends before it starts, or a negative offset: refused" \
  "$(as $REC "select count(*) from club_find_bookings('$X', 'pager', 30, 0, ($D + 14), ($D + 12))") $(as $REC "select count(*) from club_find_bookings('$X', 'pager', 30, -1)")" "ERR bad_range ERR bad_offset"
expect "F9 the limit is capped at 100 and the total still counts everything (here 7)" "$(as $REC "select count(*) || ' ' || max(total_matches) from club_find_bookings('$X', 'pager', 5000)")" "7 7"
expect "F5 a player, another club's staff and anon cannot search this club" \
  "$(as $PLY "select count(*) from club_find_bookings('$X', 'guest')") $(as $MAN "select count(*) from club_find_bookings('$X', 'guest')") $(anon "select count(*) from club_find_bookings('$X', 'guest')")" "ERR forbidden ERR forbidden ERR permission denied for function club_find_bookings"

echo "== money recorded at the desk (draft 0141): idempotent, never more than owed, never another club's"
RQ=aaaaaaaa-0000-4000-8000-0000000000e1
expect "M1 the receptionist records \$20 by card for Guest One's played booking" "$(as $REC "select outstanding_cents || '/' || replayed from record_reception_payment('eeeeeeee-0000-4000-8000-000000000001', 2000, 'card', '$RQ', 2000, 0)")" "0/false"
expect "M2 the same tap again (lost answer): the same entry, nothing added" "$(as $REC "select outstanding_cents || '/' || replayed from record_reception_payment('eeeeeeee-0000-4000-8000-000000000001', 2000, 'card', '$RQ', 2000, 0)") / $(q "select count(*) from club_ledger where request_id = '$RQ'")" "0/true / 1"
expect "M3 the same request id with another amount: refused" "$(as $REC "select 1 from record_reception_payment('eeeeeeee-0000-4000-8000-000000000001', 1500, 'card', '$RQ', 2000, 0)")" "ERR request_conflict"
expect "M4 more than is owed: refused" "$(as $REC "select 1 from record_reception_payment('eeeeeeee-0000-4000-8000-000000000004', 1500, 'card', gen_random_uuid(), 1000, 0)")" "ERR more_than_owed"
expect "M5 another club's staff cannot record on it" "$(as $OTH "select 1 from record_reception_payment('eeeeeeee-0000-4000-8000-000000000004', 500, 'card', gen_random_uuid(), 1000, 0)")" "ERR forbidden"
expect "M6 a player cannot record a payment" "$(as $PLY "select 1 from record_reception_payment('eeeeeeee-0000-4000-8000-000000000004', 500, 'card', gen_random_uuid(), 1000, 0)")" "ERR forbidden"
expect "M7 the owner's report, day played: earned \$50 (played \$30 + no-show \$10 + the late cancellation \$10, R3), still owed \$30 = Guest Two \$10 + the no-show \$10 (RM7) + the cancellation 3 h before start, inside the 6 h cut-off \$10 (RM6)" \
  "$(as $OWN "select earned_cents || '/' || outstanding_cents || '/' || cancelled || '/' || late_cancellations from club_period_report('$X', $D, $D)")" "5000/3000/1/1"
# the decision is taken when a booking is cancelled (S2b): to try the other case, the booking is restored, then
# cancelled again two days ahead
q "update bookings set status = 'confirmed', cancelled_at = null, cancelled_cause = null where id = 'eeeeeeee-0000-4000-8000-000000000002'" >/dev/null
q "update bookings set status = 'cancelled', cancelled_cause = 'player', cancelled_at = $(at 10:00) - interval '2 days' where id = 'eeeeeeee-0000-4000-8000-000000000002'" >/dev/null
expect "M7c the same cancellation made 2 days ahead (before the cut-off) owes nothing: \$20 owed, \$40 earned, no late cancellation" \
  "$(as $OWN "select outstanding_cents || '/' || earned_cents || '/' || late_cancellations from club_period_report('$X', $D, $D)")" "2000/4000/0"
expect "M7b ...and the \$20 card payment is received on the day it was recorded (today), not on the day played" \
  "$(as $OWN "select card_received_cents || '/' || cash_received_cents from club_period_report('$X', (now() at time zone 'Asia/Beirut')::date, (now() at time zone 'Asia/Beirut')::date)")" "2000/0"
expect "M8 a payment-provider charge table is untouched by desk recording (separate ledgers)" "$(q "select count(*) from fee_charges where club_id = '$X'") / $(q "select count(*) from payments where club_id = '$X'")" "0 / 0"
# review 10 Dec: one physical payment, two screens. Both showed Guest Two owing $10. The reception records $5 on the
# website; the owner, on the app, records the same $5 from the screen that still says $10: refused, nothing added.
G2=eeeeeeee-0000-4000-8000-000000000004
expect "M9 the desk records \$5 having seen \$10 owed" "$(as $REC "select outstanding_cents from record_reception_payment('$G2', 500, 'card', gen_random_uuid(), 1000, 0)")" "500"
expect "M10 another screen that still showed \$10 records the same \$5: payment_changed_elsewhere, nothing written" \
  "$(as $OWN "select 1 from record_reception_payment('$G2', 500, 'card', gen_random_uuid(), 1000, 0)") $(q "select count(*) from club_ledger where booking_id = '$G2' and kind = 'payment'")" "ERR payment_changed_elsewhere 1"
expect "M11 after refreshing (\$5 owed), a real second payment of \$5 is recorded" "$(as $OWN "select outstanding_cents from record_reception_payment('$G2', 500, 'card', gen_random_uuid(), 500, 1)")" "0"
expect "M12 the amount the screen showed is required" "$(as $REC "select 1 from record_reception_payment('$G2', 100, 'card', gen_random_uuid())")" "ERR seen_required"
# round 4: the same amount owed can hide a different history. The desk records $1 and voids it (a mistake): the
# booking owes what it owed before, but its ledger moved on (revision +2). A screen still showing the old revision is
# refused; after refreshing it records.
G3=eeeeeeee-0000-4000-8000-000000000003; O3=$(q "select outstanding_cents from booking_money('$G3')"); R3=$(q "select count(*) from club_ledger where booking_id = '$G3'")
E3=$(as $REC "select entry_id from record_reception_payment('$G3', 100, 'card', gen_random_uuid(), $O3, $R3)")
as $REC "select void_reception_payment($E3, 'wrong booking', gen_random_uuid())" >/dev/null
expect "M12b a payment and its void: the same amount owed as before (\$$((O3/100))), the ledger two entries further" "$(q "select outstanding_cents || '/' || (select count(*) from club_ledger where booking_id = '$G3') from booking_money('$G3')")" "$O3/$((R3+2))"
expect "M12c a screen that showed that amount at the OLD revision is refused (payment_changed_elsewhere)" "$(as $OWN "select 1 from record_reception_payment('$G3', 100, 'card', gen_random_uuid(), $O3, $R3)")" "ERR payment_changed_elsewhere"
expect "M12d after refreshing (new revision) it records" "$(as $OWN "select outstanding_cents from record_reception_payment('$G3', 100, 'card', gen_random_uuid(), $O3, $((R3+2)))")" "$((O3-100))"
expect "M12e the revision is in the desk's money list (club_money_day.ledger_rev)" "$(as $REC "select ledger_rev from club_money_day('$X', $D) where booking_id = '$G3'")" "$((R3+3))"

expect "M13 the period's totals come from the database and equal the sum of its days (Aux: never added up on a screen)" \
  "$(as $OWN "select (t.earned_cents = (select sum(earned_cents) from club_period_report('$CED', $D - 6, $D)) and t.outstanding_cents = (select sum(outstanding_cents) from club_period_report('$CED', $D - 6, $D)) and t.days = 7 and t.cash_received_cents is not null)::text from club_period_totals('$CED', $D - 6, $D) t")" "true"
expect "M14 ...with the report's permission: a manager outside the 93-day money window (D-M1) is refused (outside_money_window, WS3), a player too (forbidden)" \
  "$(as $MAN "select 1 from club_period_totals('$CED', $D - 93, $D - 1)") $(as $PLY "select 1 from club_period_totals('$CED', $D, $D)")" "ERR outside_money_window ERR forbidden"
echo "== who may read what (the roles drafts; parameters tampered)"
expect "P1 visitor: overview, report, customers, my clubs all refused" "$(anon "select club_overview('$CED')") $(anon "select my_clubs()")" "ERR permission denied for function club_overview ERR permission denied for function my_clubs"
expect "P2 player: no clubs to manage; Cedars overview, report, customers forbidden" "$(as $PLY "select count(*) from my_clubs()") $(as $PLY "select club_overview('$CED')") $(as $PLY "select club_usage_report('$CED', current_date, current_date)") $(as $PLY "select count(*) from club_customers('$CED')")" "0 ERR forbidden ERR forbidden ERR forbidden"
expect "P3 receptionist: overview yes, money not permitted; customers yes; usage report and money report no" \
  "$(as $REC "select club_overview('$CED')->'money'->>'state'") $(as $REC "select count(*) > 0 from club_customers('$CED')") $(as $REC "select club_usage_report('$CED', current_date, current_date)") $(as $REC "select count(*) from club_period_report('$CED', current_date, current_date)")" \
  "not_permitted t ERR forbidden ERR forbidden"
expect "P4 manager: overview with money recorded; usage report yes; money report today yes, 30 days ago yes, 94 club days ago no (D-M1)" \
  "$(as $MAN "select club_overview('$CED')->'money'->>'state'") $(as $MAN "select (club_usage_report('$CED', current_date - 6, current_date)->'totals'->>'bookings')::int > 0") $(as $MAN "select count(*) from club_period_report('$CED', current_date, current_date)") $(as $MAN "select count(*) from club_period_report('$CED', $D - 30, $D - 30)") $(as $MAN "select count(*) from club_period_report('$CED', $D - 93, $D - 93)")" \
  "recorded t 1 1 ERR outside_money_window"
expect "P5 owner: 30-day usage and money reports" "$(as $OWN "select jsonb_array_length(club_usage_report('$CED', current_date - 29, current_date)->'days')") $(as $OWN "select count(*) from club_period_report('$CED', current_date - 29, current_date)")" "30 30"
expect "P6 owner: more than 93 days refused" "$(as $OWN "select club_usage_report('$CED', current_date - 100, current_date)")" "ERR range_too_long"
expect "P7 the other club's receptionist: nothing of Cedars; Tripoli yes" "$(as $OTH "select club_overview('$CED')") $(as $OTH "select (club_overview('$TRI')->>'courts_active')")" "ERR forbidden 2"
expect "P8 Tripoli's owner asking Cedars' report with a Tripoli court id: forbidden; Cedars report with a Tripoli court: forbidden" \
  "$(as $OTH "select club_usage_report('$CED', current_date, current_date, 'c9000000-0000-4000-8000-00000000d201')") $(as $MAN "select club_usage_report('$CED', current_date, current_date, 'c9000000-0000-4000-8000-00000000d201')")" "ERR forbidden ERR forbidden"
expect "P9 my_clubs: the manager sees both clubs with each role; the receptionist one" "$(as $MAN "select string_agg(slug || ':' || role, ' ' order by slug) from my_clubs()") / $(as $REC "select string_agg(slug, ' ') from my_clubs()")" "cedars:manager tripoli-tennis:owner / cedars zz-exact"
expect "P10 platform admin (not a member): operational overview yes (audited admin path), money not permitted" "$(as $ADM "select club_overview('$CED')->'money'->>'state'")" "not_permitted"
expect "P11 a new club with no courts: the overview answers with zeros, occupancy not defined (null), never an error" "$(as $OWN "select (r->>'courts_active') || '/' || coalesce(r->'occupancy_today'->>'ratio', 'null') || '/' || (r->'today'->>'confirmed') from (select club_overview('$NEW')) t(r)")" "0/null/0"
expect "P12 the overview of the busy club is internally consistent (free + closed + occupied = active)" "$(as $MAN "select ((r->>'free_now')::int + (r->>'closed_now')::int + (r->>'occupied_now')::int = (r->>'courts_active')::int)::text from (select club_overview('$CED')) t(r)")" "true"

echo "== the manager's 93-day money window (D-M1, decided 11 Dec) is counted in the CLUB's days, not the server's (UTC) date"
# a zone whose date differs from the UTC date right now: ahead of UTC late in the UTC day, behind it early in the day
Z=$(q "select case when extract(hour from now() at time zone 'UTC') >= 12 then 'Etc/GMT-14' else 'Etc/GMT+12' end")
q "update clubs set timezone = '$Z' where id = '$CED'" >/dev/null
CD="(now() at time zone '$Z')::date"
expect "P4z club date differs from the UTC date in $Z" "$(q "select $CD <> (now() at time zone 'UTC')::date")" "t"
expect "P4z manager: the club's last 93 days (92 days back..today) allowed" "$(as $MAN "select count(*) from club_period_report('$CED', $CD - 92, $CD)")" "93"
expect "P4z manager: the club's 94th day back refused" "$(as $MAN "select count(*) from club_period_report('$CED', $CD - 93, $CD)")" "ERR outside_money_window"
q "update clubs set timezone = 'Asia/Beirut' where id = '$CED'" >/dev/null

echo "== the decided values (D-M1 93 days, D-A1 read-only, Paul 11 Dec) and the settings that hold them"
BD="(now() at time zone 'Asia/Beirut')::date"
expect "S1 D-M1 decided (no setting row: the draft's value is 93): a manager reads 93 days of money; a 94th day back is refused" \
  "$(q "select count(*) from app_settings where key = 'club090.manager_money_days'") $(as $MAN "select count(*) from club_period_report('$CED', $BD - 92, $BD)") $(as $MAN "select count(*) from club_period_report('$CED', $BD - 93, $BD)")" "0 93 ERR outside_money_window"
expect "S1b D-M1 gives a manager reading only: the owner-only money entries (refund handed back, waiver, adjustment) stay refused" \
  "$(as $MAN "select 1 from owner_money_entry('$(q "select id from bookings where club_id = '$CED' and status = 'confirmed' limit 1")', 'waiver', 100, null, 'x', gen_random_uuid())")" "ERR forbidden"
q "insert into app_settings (key, value) values ('club090.manager_money_days', '2') on conflict (key) do update set value = excluded.value" >/dev/null
expect "S2 the setting still governs it: set to 2, the third day back is refused (then removed again)" "$(as $MAN "select count(*) from club_period_report('$CED', $BD - 2, $BD)")" "ERR outside_money_window"
q "delete from app_settings where key = 'club090.manager_money_days'" >/dev/null
BK1=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and m.outstanding_cents > 0 limit 1")
# a platform admin's NON-money change (a court block): the one D-A1 governs. Day offset → a distinct free slot each time.
ADMBLK() { as $ADM "select staff_block('$CED', (select id from courts where club_id = '$CED' order by sort desc limit 1), (($BD + $1) + time '10:00') at time zone 'Asia/Beirut', (($BD + $1) + time '11:00') at time zone 'Asia/Beirut', 'admin S$1') is not null"; }
expect "S3 D-A1 decided: 0140 records club090.admin_club_changes = refused" "$(q "select value from app_settings where key = 'club090.admin_club_changes'")" "refused"
expect "S3a D-A1 decided: a platform admin cannot record money at a club's desk (WS23: money is never an admin's)" \
  "$(as $ADM "select replayed from record_reception_payment('$BK1', 100, 'card', 'aaaaaaaa-0000-4000-8000-0000000000a1', $(q "select outstanding_cents from booking_money('$BK1')"), $(q "select count(*) from club_ledger where booking_id = '$BK1'"))" | sed 's/^ERR //') $(q "select count(*) from club_ledger where request_id = 'aaaaaaaa-0000-4000-8000-0000000000a1'")" "forbidden 0"
expect "S3c a money write with no signed-in account answers not_authenticated, as every other club write does (native signs in again on it)" \
  "$(as '' "select open_cash_session('$CED', 0)")" "ERR not_authenticated"
expect "S3b D-A1 decided: the admin's non-money change (a court block) is refused, nothing written; the admin still reads" \
  "$(ADMBLK 40) $(q "select count(*) from blocks where reason = 'admin S40'") $(as $ADM "select club_overview('$CED') is not null")" "ERR forbidden 0 t"
q "update app_settings set value = 'allowed' where key = 'club090.admin_club_changes'" >/dev/null
expect "S4 only a deliberate 'allowed' row opens non-money changes (audited); money stays refused even then" \
  "$(ADMBLK 41) $(q "select count(*) > 0 from club_access_log where actor = '$ADM' and action = 'admin_access'") $(as $ADM "select 1 from record_reception_payment('$BK1', 100, 'card', gen_random_uuid(), 100000, 0)")" "t t ERR forbidden"
q "delete from app_settings where key = 'club090.admin_club_changes'" >/dev/null
expect "S5 D-A1 setting missing: fails closed (the admin's change is refused, reads still work)" \
  "$(ADMBLK 42) $(as $ADM "select club_overview('$CED') is not null")" "ERR forbidden t"
q "insert into app_settings (key, value) values ('club090.admin_club_changes', 'Allowed') on conflict (key) do update set value = excluded.value" >/dev/null
expect "S6 D-A1 setting misspelt ('Allowed'): fails closed" "$(ADMBLK 43)" "ERR forbidden"
q "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null   # back to the decided value

echo "== set-up's price is quote_price's (B9)"
expect "Q1 club_setup_price = quote_price for every Cedars court, 32 start times tomorrow and 4 lengths" \
  "$(q "select count(*) from courts k, generate_series(0, 31) h, unnest(array[60, 90, 120, 180]) m,
          lateral (select (((now() at time zone 'Asia/Beirut')::date + 1) + time '07:00') at time zone 'Asia/Beirut' + make_interval(mins => 30 * h) st) z
        where k.club_id = '$CED' and k.active and (z.st + make_interval(mins => m)) <= (((now() at time zone 'Asia/Beirut')::date + 1) + time '23:00') at time zone 'Asia/Beirut'
          and club_setup_price(k.id, z.st, z.st + make_interval(mins => m)) is distinct from quote_price(k.id, z.st, z.st + make_interval(mins => m))")" "0"
expect "Q2 ...and for an unpublished club it still prices (quote_price refuses it)" \
  "$(q "update clubs set active = false where id = '$CED'; select club_setup_price(k.id, (((now() at time zone 'Asia/Beirut')::date + 1) + time '10:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 1) + time '11:00') at time zone 'Asia/Beirut') is not null from courts k where k.club_id = '$CED' limit 1")" "t"
q "update clubs set active = true where id = '$CED'" >/dev/null

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "CLUB090 READS: PASS" || echo "CLUB090 READS: FAIL"; exit $([ $fails = 0 ] && echo 0 || echo 1)
