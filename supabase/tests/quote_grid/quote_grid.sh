#!/usr/bin/env bash
# F-QP1: draft 0137 (booking_quote refuses a length the booking paths refuse). Local, throwaway database
# (0001–0135 + seed), no staging or live. Before/after on the same database, so every "unchanged" is measured.
#   PSQL="sudo -u postgres psql" bash supabase/tests/quote_grid/quote_grid.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_quote_grid
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
for f in $(ls supabase/migrations/*.sql | sort | awk -F/ '$NF < "0136_"'); do
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "BUILD FAILED: $f"; exit 2; }
done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
q() { $PSQL -X -q -At -d $DB -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
asanon() { q "set role anon; $1"; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }

# a second club on a 90-minute grid (demo, visible), its own price rule: $35 an hour all week
q "insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, is_demo, payment_mode, timezone)
   values ('zz grid 90', 'zz-grid-90', 90, 6, '08:00', '23:00', 90, 180, true, 'simulated', 'Asia/Beirut')" >/dev/null
q "insert into courts (club_id, name, sport, surface, sort) select id, 'G1', 'padel', 'turf', 1 from clubs where slug = 'zz-grid-90'" >/dev/null
q "insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) select id, 127, '00:00', '23:59:59', 35 from clubs where slug = 'zz-grid-90'" >/dev/null
G=$(q "select k.id from courts k join clubs c on c.id = k.club_id where c.slug = 'zz-grid-90'")
B=$(q "select k.id from courts k join clubs c on c.id = k.club_id where c.slug = 'batroun' order by k.sort limit 1")
[ -n "$G" ] && [ -n "$B" ] || { echo "SETUP FAILED"; exit 2; }
S="(((now() at time zone 'Asia/Beirut')::date + 3) + time '11:00') at time zone 'Asia/Beirut'"
quote() { asanon "select coalesce(booking_quote('$1', $S, $S + interval '$2 minutes')->>'court_price', 'null')"; }
# every quote the 30-minute club can be asked for in a day: 48 starts × lengths 30..210, as one fingerprint
SWEEP="select md5(string_agg(coalesce(r, 'ERR'), ',' order by s, m)) from (
  select s, m, (select booking_quote('$B', t0 + make_interval(mins => s * 30), t0 + make_interval(mins => s * 30 + m))->>'total') r
    from (select ((((now() at time zone 'Asia/Beirut')::date + 3)::timestamp) at time zone 'Asia/Beirut') t0) z,
         generate_series(0, 47) s, generate_series(60, 180, 30) m) x"

echo "== before (0130's booking_quote)"
chk "B1 the defect: 60 min on a 90-minute grid is quoted (one 90-minute step)" "$(quote $G 60)" "52.50"
b2=$(quote $B 30); chk "B2 below the minimum on a 30-minute grid (30 < 60) is quoted too (a price, not a refusal)" "$(echo "$b2" | grep -cE '^[0-9]+\.[0-9]{2}$')" "1"
before90=$(quote $G 90); before180=$(quote $G 180); before_sweep=$(asanon "$SWEEP")
before_src=$(q "select md5(prosrc) from pg_proc where proname = 'booking_quote'")
before_long=$(quote $G 270); before_rev=$(asanon "select booking_quote('$G', $S, $S - interval '1 hour')"); before_null=$(asanon "select booking_quote('$G', null, $S)")

echo "== apply draft 0137"
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/drafts/0137_quote_refuses_off_grid.sql >/dev/null 2>&1 || { echo "APPLY FAILED"; exit 2; }
chk "Q1 60 min on a 90-minute grid: bad_duration (the booking paths' word)" "$(quote $G 60)" "ERR bad_duration"
chk "Q2 45 min on a 90-minute grid: bad_duration" "$(quote $G 45)" "ERR bad_duration"
chk "Q3 135 min on a 90-minute grid (1.5 steps, inside min..max): bad_duration" "$(quote $G 135)" "ERR bad_duration"
chk "Q4 30 min where the minimum is 60: bad_duration" "$(quote $B 30)" "ERR bad_duration"
chk "Q5 90 and 180 min: the same price as before" "$(quote $G 90) $(quote $G 180)" "$before90 $before180"
chk "Q6 every valid quote of a 30-minute club over a day (48 starts × 60..180): identical to before" "$(asanon "$SWEEP")" "$before_sweep"
chk "Q7 above the maximum: unchanged (too_long, from quote_price)" "$(quote $G 270)" "$before_long"
chk "Q8 reversed and missing times: unchanged (bad_range)" "$(asanon "select booking_quote('$G', $S, $S - interval '1 hour')") | $(asanon "select booking_quote('$G', null, $S)")" "$before_rev | $before_null"
chk "Q9 quote_price itself unchanged (staff paths price through it)" "$(q "select quote_price('$G', $S, $S + interval '60 minutes')")" "52.50"
chk "Q10 grants unchanged: anon and authenticated execute, public not" \
  "$(q "select has_function_privilege('anon', 'booking_quote(uuid,timestamptz,timestamptz)', 'execute')::text || has_function_privilege('authenticated', 'booking_quote(uuid,timestamptz,timestamptz)', 'execute')::text || (select count(*) from aclexplode((select proacl from pg_proc where proname = 'booking_quote')) a where a.grantee = 0)::text")" "truetrue0"

echo "== undo (0137_down) and again"
after_src=$(q "select md5(prosrc) from pg_proc where proname = 'booking_quote'")
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/drafts/0137_down.sql >/dev/null 2>&1 || { echo "DOWN FAILED"; exit 2; }
chk "U1 after the undo: 0130's behaviour (60 min quoted again)" "$(quote $G 60)" "52.50"
chk "U2 after the undo: the function body is 0130's, byte for byte" "$(q "select md5(prosrc) from pg_proc where proname = 'booking_quote'")" "$before_src"
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/drafts/0137_quote_refuses_off_grid.sql >/dev/null 2>&1
chk "U3 re-applied: the same function as the first apply" "$(q "select md5(prosrc) from pg_proc where proname = 'booking_quote'")" "$after_src"

echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "F-QP1 DRAFT 0137: PASS" || { echo "F-QP1 DRAFT 0137: FAIL"; exit 1; }
