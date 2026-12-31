#!/usr/bin/env bash
# Campaign IV, WS17: the club reads and writes at a dataset far above the pilot's, with their plans. Scratch copy of
# club090. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/perf_scale.sh
# Dataset (DAYS=730 by default): Cedars' 7 courts booked 07:00–23:00 every hour for DAYS days back and 30 ahead at
# ~75 % occupancy (about 60,000 bookings at the default), 15,000 distinct walk-in guests, a payment (cash or card)
# on every past booking, a void on 2 %, refunds and waivers on 1 %, one drawer per day; Batroun and Tripoli the same
# at a third of the density (other clubs' rows in the same tables, as in production). Written as the desk would have
# (database owner, triggers off for speed; the exclusion constraint stays on and holds).
# Measured as the members who call them (average of 3 after one warm-up): the interactive reads under 300 ms, the
# period reads (93-day report, totals) under 2 s, the writes under 300 ms. the plan of every statement each one runs
# (auto_explain, nested) is written to $OUT/plans/; a sequential scan of bookings or club_ledger in an interactive read is reported.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_perfscale; DAYS=${DAYS:-730}
OUT=${OUT:-/tmp/club090_perfscale}; mkdir -p $OUT/plans
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '[ "${KEEP_DB:-}" = 1 ] || $PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT   # KEEP_DB=1: keep the scaled database (customers_load.sh)
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | tail -1; }
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
t0=$(date +%s)
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 >/dev/null <<SQL || { echo "dataset failed"; exit 2; }
set session_replication_role = replica;
-- hourly slots, ~75 % taken (a hash decides), on every court of the three clubs; free slots stay free
insert into bookings (club_id, court_id, guest_name, guest_phone, start_at, end_at, status, source, price_usd, created_by, created_at)
select k.club_id, k.id, 'Perf guest ' || (abs(hashtext(k.id::text || d::text || h::text)) % 15000),
       '03 ' || lpad((abs(hashtext(k.id::text || d::text || h::text)) % 15000)::text, 6, '0'),
       ((current_date + d) + make_time(h, 0, 0)) at time zone 'Asia/Beirut', ((current_date + d) + make_time(h + 1, 0, 0)) at time zone 'Asia/Beirut',
       'confirmed', 'staff', 24, '$REC', ((current_date + d) + make_time(h, 0, 0)) at time zone 'Asia/Beirut' - interval '2 days'
  from courts k join clubs c on c.id = k.club_id cross join generate_series(-$DAYS, 30) d cross join generate_series(7, 22) h
 where c.slug in ('cedars', 'batroun', 'tripoli-tennis') and k.active
   and abs(hashtext(k.id::text || d::text || h::text)) % 100 < case when c.slug = 'cedars' then 75 else 25 end
   and not exists (select 1 from bookings b where b.court_id = k.id and b.status in ('confirmed', 'pending')
                    and b.period && tstzrange(((current_date + d) + make_time(h, 0, 0)) at time zone 'Asia/Beirut', ((current_date + d) + make_time(h + 1, 0, 0)) at time zone 'Asia/Beirut'));
-- one drawer per club and day, for the cash
insert into cash_sessions (club_id, opened_by, opened_at, float_cents, closed_at, counted_cents, expected_cents)
select c.id, '$REC', ((current_date + d) + time '07:00') at time zone 'Asia/Beirut', 0, ((current_date + d) + time '23:30') at time zone 'Asia/Beirut', 0, 0
  from clubs c cross join generate_series(-$DAYS, -1) d where c.slug in ('cedars', 'batroun', 'tripoli-tennis');
-- a payment on every past booking of the dataset
insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, request_id, session_id)
select b.club_id, b.id, 'payment', case when abs(hashtext(b.id::text)) % 3 = 0 then 'card' else 'cash' end, 2400, '$REC', b.end_at, gen_random_uuid(),
       case when abs(hashtext(b.id::text)) % 3 = 0 then null else (select s.id from cash_sessions s where s.club_id = b.club_id and b.end_at between s.opened_at and s.closed_at limit 1) end
  from bookings b where b.guest_name like 'Perf guest %' and b.end_at < now();
-- voids on 2 %, waivers and refunds on 1 %
insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, request_id, voids_id, reason, session_id)
select l.club_id, l.booking_id, 'void', l.method, -l.amount_cents, '$REC', l.recorded_at + interval '5 minutes', gen_random_uuid(), l.id, 'typed twice', l.session_id
  from club_ledger l join bookings b on b.id = l.booking_id where b.guest_name like 'Perf guest %' and l.kind = 'payment' and abs(hashtext(l.id::text)) % 100 < 2;
insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, request_id, reason)
select l.club_id, l.booking_id, 'waiver', null, 200, '$OWN', l.recorded_at + interval '1 day', gen_random_uuid(), 'goodwill'
  from club_ledger l join bookings b on b.id = l.booking_id where b.guest_name like 'Perf guest %' and l.kind = 'payment' and abs(hashtext(l.id::text || 'w')) % 100 < 1;
set session_replication_role = origin;
analyze;
SQL
# the report's first version (before the set-based rewrite, WS17), renamed zz_old_club_period_report, from git
OLD_REF=${OLD_REF:-914ff1b5}
git show "$OLD_REF:supabase/drafts/0141_club_money.sql" | awk '/^create or replace function club_period_report\(/{f=1} f{print} f&&/^end \$\$;/{exit}' \
  | sed 's/^create or replace function club_period_report(/create or replace function zz_old_club_period_report(/' \
  | $PSQL -X -q -d $T -v ON_ERROR_STOP=1 >/dev/null || { echo "could not load the report's first version from $OLD_REF"; exit 2; }
$PSQL -X -q -d $T -c "grant execute on function zz_old_club_period_report(uuid, date, date) to authenticated" >/dev/null
NB=$(q "select count(*) from bookings"); NL=$(q "select count(*) from club_ledger"); NC=$(q "select count(distinct lower(guest_name)) from bookings where club_id = '$CED'")
echo "     dataset: $NB bookings, $NL ledger rows, $NC walk-in names at Cedars, $(q "select count(*) from cash_sessions") drawers; built in $(( $(date +%s) - t0 )) s"
chk "D1 the dataset kept every booking invariant: no overlap on any court" \
  "$(q "select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period and a.status in ('confirmed','pending') and b.status in ('confirmed','pending')")" "0"
# t <who> <label> <budget ms> <sql>: average of 3 after a warm-up, and the plan
t() {
  local who=$1 label=$2 budget=$3 sql=$4
  local ms; ms=$({ echo "set role authenticated; set request.jwt.claim.sub = '$who';"; echo "$sql;"; echo '\timing on'; for i in 1 2 3; do echo "$sql;"; done; } \
      | $PSQL -X -q -At -d $T 2>&1 | grep -oE '^Time: [0-9.]+' | awk '{s+=$2; n++} END {if (n) printf "%.0f", s/n; else print "ERR"}')
  # the plans of every statement the function runs inside (auto_explain, nested statements, to this session)
  { echo "load 'auto_explain'; set auto_explain.log_min_duration = 0; set auto_explain.log_nested_statements = on; set auto_explain.log_analyze = on; set auto_explain.log_level = notice;"
    echo "set role authenticated; set request.jwt.claim.sub = '$who';"; echo "$sql;"; } \
      | $PSQL -X -q -d $T > "$OUT/plans/$label.txt" 2>&1
  printf '     %-48s %6s ms (budget %s)\n' "$label" "$ms" "$budget"
  [ "$budget" = - ] && return   # measured for comparison only, not a check
  chk "P $label under $budget ms" "$([ "$ms" != ERR ] && [ "$ms" -lt "$budget" ] && echo yes || echo "no ($ms ms)")" "yes"
}
D="(now() at time zone 'Asia/Beirut')::date"
# R: the rewritten report gives the first version's answer, row for row, as the owner, on several periods and clubs
for a in "'$CED', $D - 92, $D" "'$CED', $D - 30, $D + 29" "'$CED', $D - 457, $D - 365" "'$CED', $D, $D" "'$CED', date '2026-03-20', date '2026-04-05'" "'$CED', date '2025-10-20', date '2025-11-05'"; do
  chk "R the report equals its first version, every row and column: ($a)" \
    "$($PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$OWN';" -c "select count(*) from ((select * from club_period_report($a) except all select * from zz_old_club_period_report($a)) union all (select * from zz_old_club_period_report($a) except all select * from club_period_report($a))) z" | tail -1) $($PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$OWN';" -c "select count(*) from club_period_report($a)" | tail -1)" \
    "0 $($PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$OWN';" -c "select count(*) from zz_old_club_period_report($a)" | tail -1)"
done
t $OWN "first version: club_period_report (93 days)" - "select count(*) from zz_old_club_period_report('$CED', $D - 92, $D)"
K=$(q "select customer_key from club_customers('$CED', 'Perf guest 1234', 5, 0)" 2>/dev/null)
[ -z "$K" ] && K=$($PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$MAN';" -c "select customer_key from club_customers('$CED', 'Perf guest 1234', 5, 0) limit 1" | tail -1)
B=$(q "select id from bookings where club_id = '$CED' and guest_name like 'Perf guest %' and end_at < now() order by end_at desc limit 1")
t $REC "desk_bookings (today)" 300 "select count(*) from desk_bookings('$CED', $D::timestamptz, $D::timestamptz + interval '1 day', null)"
t $REC "club_money_day (today)" 300 "select count(*) from club_money_day('$CED', $D)"
t $MAN "club_money_day (T-60)" 300 "select count(*) from club_money_day('$CED', $D - 60)"
t $MAN "club_customers (search 'perf guest 12')" 300 "select count(*) from club_customers('$CED', 'perf guest 12', 30, 0)"
t $MAN "club_customers (search a phone)" 300 "select count(*) from club_customers('$CED', '03 001234', 30, 0)"
# 13 Dec: the two broadest reads were not measured: the full list (no search — what the Customers page opens with)
# and a short phone prefix that matches thousands of numbers
t $MAN "club_customers (no search: the full list)" 300 "select count(*) from club_customers('$CED', null, 50, 0)"
t $MAN "club_customers (broad phone prefix '+961 3 00')" 300 "select count(*) from club_customers('$CED', '+961 3 00', 50, 0)"
t $MAN "club_customer_bookings (one guest)" 300 "select count(*) from club_customer_bookings('$CED', '$K', 30, 0)"
t $MAN "club_overview" 500 "select club_overview('$CED') is not null"
t $OWN "club_period_report (93 days)" 2000 "select count(*) from club_period_report('$CED', $D - 92, $D)"
t $OWN "club_period_totals (93 days)" 2000 "select count(*) from club_period_totals('$CED', $D - 92, $D)"
t $OWN "club_period_report (93 days, a year ago)" 2000 "select count(*) from club_period_report('$CED', $D - 457, $D - 365)"
t $MAN "club_staff_close (today)" 300 "select count(*) from club_staff_close('$CED', $D)"
t $MAN "club_booking_ledger (one booking)" 300 "select count(*) from club_booking_ledger('$B')"
t $OWN "booking_money (one booking)" 100 "select outstanding_cents from booking_money('$B')"
SQ=$(q "select id from courts where club_id = '$CED' and name ilike 'squash%' limit 1")
# the desk's walk-in at scale: 4 free hours on Squash 25–29 days ahead, one walk-in each (first one a warm-up)
FREE=$(q "select string_agg(to_char(s, 'YYYY-MM-DD HH24:MI'), ',') from (select s from generate_series(($D + 25)::timestamp + time '07:00', ($D + 29)::timestamp + time '21:00', interval '1 hour') s
           where extract(hour from s) between 7 and 21 and not exists (select 1 from bookings b where b.court_id = '$SQ' and b.status in ('confirmed','pending')
             and b.period && tstzrange(s at time zone 'Asia/Beirut', (s + interval '1 hour') at time zone 'Asia/Beirut')) limit 4) x")
WS=$({ echo "set role authenticated; set request.jwt.claim.sub = '$REC';"; i=0; for f in ${FREE//,/ }; do :; done
       IFS=, read -ra FS <<< "$FREE"; for i in 0 1 2 3; do [ $i = 1 ] && echo '\timing on'
         echo "select count(*) from staff_book_req('$CED', '$SQ', '${FS[$i]}'::timestamp at time zone 'Asia/Beirut', ('${FS[$i]}'::timestamp + interval '1 hour') at time zone 'Asia/Beirut', 'Perf walk-in', '03 999 999', gen_random_uuid());"; done; } \
     | $PSQL -X -q -At -d $T 2>&1 | grep -oE '^Time: [0-9.]+' | awk '{s+=$2; n++} END {if (n == 3) printf "%.0f", s/n; else print "ERR"}')
printf '     %-48s %6s ms (budget %s)\n' "staff_book_req (a walk-in)" "$WS" 300
chk "P staff_book_req (a walk-in) under 300 ms" "$([ "$WS" != ERR ] && [ "$WS" -lt 300 ] && echo yes || echo "no ($WS ms)")" "yes"
SEQ=$(grep -lE "Seq Scan on (bookings|club_ledger)( |$)" $OUT/plans/*.txt 2>/dev/null | xargs -r -n1 basename | sed 's/\.txt$//' | tr '\n' ';')
echo "     plans with a sequential scan of bookings or club_ledger: ${SEQ:-none}"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "PERF AT SCALE: PASS" || echo "PERF AT SCALE: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
