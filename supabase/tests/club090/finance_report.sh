#!/usr/bin/env bash
# Review 10 Dec, R3 and item 8: club_period_report against a small synthetic dataset whose every figure is worked out
# by hand below (not by the database). Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/finance_report.sh
# CONTROL=before: the report as at ea6eaf35 (before the review): it no longer has the R3 columns, so it must FAIL.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090; T=club090_fin
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
if [ "${CONTROL:-}" = before ]; then
  was=$($PSQL -X -At -d $T -c "select md5(pg_get_functiondef('club_period_report(uuid,date,date)'::regprocedure))")
  old=$(git show ea6eaf35:supabase/drafts/0141_club_money.sql | awk '/^create or replace function club_period_report\(/,/^end \$\$;/')
  [ -n "$old" ] || mut_fail "before: the ea6eaf35 report is not readable"
  mutate_sql $T before "drop function club_period_report(uuid, date, date); $old" "select md5(pg_get_functiondef('club_period_report(uuid,date,date)'::regprocedure)) <> '$was'"
  echo "CONTROL before: the report as at ea6eaf35"
fi
mutation_required
OWN=c9000000-0000-4000-8000-00000000a001; REC=c9000000-0000-4000-8000-00000000a003; PLY=c9000000-0000-4000-8000-00000000a006
Z=c9000000-0000-4000-8000-0000000c00f1; K=c9000000-0000-4000-8000-0000000d0f11
# one court, open 07:00–23:00, $10 an hour, 6-hour cut-off; the owner of Cedars owns it
q "insert into clubs (id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, is_demo, payment_mode, active)
   values ('$Z', 'zz finance', 'zz-finance', 'Asia/Beirut', 60, 6, '07:00', '23:00', 60, 180, true, 'at_desk', true);
   insert into courts (id, club_id, name, sport, surface, sort) values ('$K', '$Z', 'Z1', 'padel', 'turf', 1);
   insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) values ('$Z', 127, '00:00', '23:59:59', 10);
   insert into club_staff (club_id, profile_id, role) values ('$Z', '$OWN', 'owner')" >/dev/null
TD="(now() at time zone 'Asia/Beirut')::date"
at() { echo "((($TD + $1) + time '$2') at time zone 'Asia/Beirut')"; }   # club day offset, local time
B() { echo "c9000000-0000-4000-8000-00000000f0$1"; }
q "insert into bookings (id, club_id, court_id, player_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd) values
   ('$(B 01)', '$Z', '$K', null, 'Walk-in A', $(at -2 08:00), $(at -2 10:00), 'confirmed', 'staff', '$REC', 20, 0),
   ('$(B 03)', '$Z', '$K', null, 'Walk-in C', $(at -2 11:00), $(at -2 12:00), 'confirmed', 'staff', '$REC', 10, 0),
   ('$(B 04)', '$Z', '$K', null, 'Walk-in D', $(at -2 12:00), $(at -2 13:00), 'confirmed', 'staff', '$REC', 10, 0),
   ('$(B 05)', '$Z', '$K', null, 'Walk-in E', $(at -2 13:00), $(at -2 14:00), 'confirmed', 'staff', '$REC', 10, 0),
   ('$(B 06)', '$Z', '$K', null, 'Walk-in F', $(at -2 14:00), $(at -2 15:00), 'confirmed', 'staff', '$REC', 10, 0),
   ('$(B 07)', '$Z', '$K', null, 'Walk-in G', $(at -1 08:00), $(at -1 09:00), 'confirmed', 'staff', '$REC', 10, 0),
   ('$(B 08)', '$Z', '$K', null, 'Walk-in H', $(at 2 08:00), $(at 2 10:00), 'confirmed', 'staff', '$REC', 20, 0);
   update bookings set status = 'no_show' where id = '$(B 03)';
   update bookings set status = 'cancelled', cancelled_cause = 'player', cancelled_at = $(at -2 10:00) where id = '$(B 04)';     -- 2 h before: late
   update bookings set status = 'cancelled', cancelled_cause = 'player', cancelled_at = $(at -4 13:00) where id = '$(B 05)';     -- 2 days before
   update bookings set status = 'cancelled', cancelled_cause = 'club', cancelled_at = $(at -2 13:00) where id = '$(B 06)'        -- the club cancelled
   " >/dev/null || { echo "SETUP FAILED"; exit 2; }
# money recorded TODAY (ledger rows written directly: this test is about the report, not the desk functions)
L() { echo "('$Z', '$(B $1)', '$2', $3, $4, '$REC', gen_random_uuid(), $5)"; }
q "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, request_id, reason) values
   $(L 01 payment "'card'" 2000 null), $(L 07 payment "'cash'" 1000 null), $(L 08 payment "'card'" 500 null), $(L 03 waiver null 400 "'goodwill'")" >/dev/null || { echo "SETUP FAILED (ledger)"; exit 2; }
COLS="bookings_played || '/' || bookings_upcoming || '/' || no_shows || '/' || cancelled || '/' || late_cancellations || '/' || reserved_future_cents || '/' || earned_cents || '/' || cash_received_cents || '/' || card_received_cents || '/' || waived_cents || '/' || outstanding_cents"
R() { as $OWN "select $COLS from club_period_report('$Z', $TD + $1, $TD + $1)"; }
#            played/upcoming/no-show/cancelled/late/future/earned/cash/card/waived/outstanding
# day −2: played A ($20) · no-show C ($10, $4 waived today) · D cancelled 2 h before (late, $10) · E 2 days before
#         (nothing) · F cancelled by the club (nothing). earned 20+10+10 = $40; owed: A paid today 0, C 10−4 = $6, D $10
chk "F1 day −2: 1 played, 1 no-show, 3 cancelled (1 late), earned \$40, still owed \$16; money is not on this day" "$(R -2)" "1/0/1/3/1/0/4000/0/0/0/1600"
chk "F2 day −1: 1 played, earned \$10, paid in cash today: nothing owed" "$(R -1)" "1/0/0/0/0/0/1000/0/0/0/0"
chk "F3 today: no bookings; the money of the day: cash \$10, card \$20 + \$5 = \$25, waived \$4" "$(R 0)" "0/0/0/0/0/0/0/1000/2500/400/0"
chk "F4 day +2: H is still to be played: \$20 booked ahead, never earned, never owed (its \$5 prepayment is today's card)" "$(R 2)" "0/1/0/0/0/2000/0/0/0/0/0"
chk "F5 a whole period (−2..+2): earned \$50 = F1 + F2; owed \$16; money \$35 + waived \$4; booked ahead \$20" \
  "$(as $OWN "select sum(earned_cents) || '/' || sum(outstanding_cents) || '/' || (sum(cash_received_cents) + sum(card_received_cents)) || '/' || sum(waived_cents) || '/' || sum(reserved_future_cents) from club_period_report('$Z', $TD - 2, $TD + 2)")" "5000/1600/3500/400/2000"
chk "F6 bookings made: all 7 were created today" "$(as $OWN "select string_agg(bookings_made::text, '/' order by day) from club_period_report('$Z', $TD - 2, $TD + 2)")" "0/0/7/0/0"
# the receivables agree with the desk's own per-booking view (one definition): club_money_day for day −2
chk "F7 the report's still-owed equals the sum of the desk's per-booking balances for that day" \
  "$(as $OWN "select sum(outstanding_cents) from club_money_day('$Z', $TD - 2)")" "1600"
# a fully waived booking keeps its earned price and shows the waiver (R3: no substitution)
q "insert into club_ledger (club_id, booking_id, kind, amount_cents, recorded_by, request_id, reason) values ('$Z', '$(B 04)', 'waiver', 1000, '$OWN', gen_random_uuid(), 'full waiver')" >/dev/null
chk "F8 D's \$10 fully waived: day −2 still earned \$40, owed \$6; today's waivers \$14" "$(as $OWN "select earned_cents || '/' || outstanding_cents from club_period_report('$Z', $TD - 2, $TD - 2)")/$(as $OWN "select waived_cents from club_period_report('$Z', $TD, $TD)")" "4000/600/1400"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "FINANCE REPORT: PASS" || { echo "FINANCE REPORT: FAIL"; exit 1; }
