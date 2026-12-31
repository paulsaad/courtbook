#!/usr/bin/env bash
# 0129 measurements (campaign §6). LOCAL ONLY, not CI: restarts the local PostgreSQL for cold runs.
#   PSQL="sudo -u postgres psql" bash supabase/tests/availability/perf.sh            -> availability/perf-results.md
# Synthetic clubs (synthetic.sql) added in steps to 1, 10, 50, 100, 500. For each size:
#   Courts list  before: club_day_slots(day)                    after: club_day_summary(day) (first page of 50)
#   club page    before: club_day_slots(day) + 1 quote_price per free tile (the app since #317 filters to one club)
#                after:  club_slots(club, day) + one quote_prices call for its free tiles
# Payload = the JSON PostgREST would send (sum of row_to_json lengths + separators), not counting HTTP headers or gzip.
# Database time = EXPLAIN ANALYZE "Execution Time". Cold = first call after a PostgreSQL restart (the OS file cache is
# NOT dropped: this is a shared-buffers-cold measurement, stated as such). Warm = median of 5 later calls.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_avperf; OUT=supabase/tests/availability/perf-results.md
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null || exit 2
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f supabase/migrations/0129_availability_api.sql >/dev/null || exit 2
q "update clubs set active = false where slug not like 'synth-%'" >/dev/null   # only the synthetic clubs are measured
# "before" = club_day_slots as it is before 0129 (0078 + 0100's search clause), kept here as zz_ref_club_day_slots
awk '/^CREATE OR REPLACE FUNCTION public.club_day_slots/{p=1} p{print} p&&/^end \$function\$;/{exit}' supabase/migrations/0078_hide_demo_clubs.sql \
  | sed "s/public.club_day_slots(/public.zz_ref_club_day_slots(/" \
  | sed "s/tw.name_ar like '%' || q || '%')/tw.name_ar like '%' || q || '%' or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active and (s2.name_en ilike '%' || q || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q || '%'))))/" \
  | $PSQL -q -d $T -X -v ON_ERROR_STOP=1 >/dev/null || exit 2
exec_ms() { q "explain (analyze, timing off, summary on) $1" | sed -n 's/^Execution Time: \([0-9.]*\) ms$/\1/p'; }
median5() { for i in 1 2 3 4 5; do exec_ms "$1"; done | sort -n | sed -n 3p; }
bytes() { q "select coalesce(sum(length(row_to_json(x)::text)), 0) + greatest(count(*) - 1, 0) + 2 from ($1) x"; }
rows() { q "select count(*) from ($1) x"; }
D="current_date + 1"
{
echo "# 0129 availability measurements ($(date -u +%Y-%m-%d), local PostgreSQL $(q "show server_version"))"
echo
echo "Synthetic clubs: 6 courts each (5 active on most), grids of 30 or 60 min, 12-15 h days, about 40% occupied. Day = tomorrow."
echo "Cold = first call after a PostgreSQL restart (OS cache not dropped). Warm = median of 5. Payload = JSON as PostgREST sends it, before gzip."
echo "Database time only (EXPLAIN ANALYZE); network round trips are extra: N requests cost N round trips (about 50-150 ms each on mobile)."
echo "jit: $(q "show jit") (local default). 0129 turns JIT off inside its functions; the 'before' function is measured as it is."
echo
echo "| clubs | Courts list before: rows / KB / requests / cold ms / warm ms | after (summary, page 50): rows / KB / requests / cold ms / warm ms | club page before: KB / requests / warm ms | club page after: KB / requests / warm ms |"
echo "|---|---|---|---|---|"
} > "$OUT"
have=0
for N in 1 10 50 100 500; do
  add=$((N - have))
  $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -v clubs=$add -v first=$((have + 1)) -c "set client_min_messages to warning" -f supabase/tests/availability/synthetic.sql >/dev/null || exit 2
  have=$N
  q "analyze" >/dev/null
  OLD="select * from zz_ref_club_day_slots($D)"; NEW="select * from club_day_summary($D, null, null, null, null, 50, 0)"
  C=$(q "select id from clubs where slug = 'synth-1'")
  sudo service postgresql restart >/dev/null 2>&1; sleep 2
  old_cold=$(exec_ms "$OLD"); new_cold=$(exec_ms "$NEW")
  old_warm=$(median5 "$OLD"); new_warm=$(median5 "$NEW")
  tiles=$(rows "select * from club_slots('$C', $D)")
  ITEMS=$(q "select coalesce(jsonb_agg(jsonb_build_object('court', court_id, 'start', start_at, 'end', start_at + make_interval(mins => (select min_booking_minutes from clubs where id = '$C')))), '[]') from club_slots('$C', $D)")
  page_old_ms=$(median5 "$OLD"); T1=$(q "select court_id || '|' || start_at || '|' || (start_at + make_interval(mins => (select min_booking_minutes from clubs where id = '$C'))) from club_slots('$C', $D) limit 1")
  one=$(median5 "select quote_price('$(echo $T1 | cut -d'|' -f1)', '$(echo $T1 | cut -d'|' -f2)', '$(echo $T1 | cut -d'|' -f3)')")
  page_new_ms=$(echo "$(median5 "select * from club_slots('$C', $D)") + $(median5 "select * from quote_prices('$ITEMS'::jsonb)")" | bc)
  pq_bytes=$(bytes "select * from quote_prices('$ITEMS'::jsonb)")
  echo "| $N | $(rows "$OLD") / $(( $(bytes "$OLD") / 1024 )) / 1 / $old_cold / $old_warm | $(rows "$NEW") / $(( $(bytes "$NEW") / 1024 )) / $(( ($N + 49) / 50 )) pages / $new_cold / $new_warm | $(( ($(bytes "$OLD") + tiles * 12) / 1024 )) / $((1 + tiles)) / $page_old_ms + ${tiles}x$one | $(( ($(bytes "select * from club_slots('$C', $D)") + pq_bytes) / 1024 )) / 2 / $page_new_ms |" >> "$OUT"
done
{
echo
echo "## Query plan: day_free_runs for one synthetic club (500-club database), tomorrow"
echo '```'
body=$(awk '/^create or replace function day_free_runs/{f=1} f&&/as \$\$$/{p=1;next} p&&/^\$\$;/{exit} p' supabase/migrations/0129_availability_api.sql)
C=$(q "select id from clubs where slug = 'synth-1'")
q "explain (analyze, buffers, costs off) $(echo "$body" | sed "s/p_club/'$C'::uuid/g; s/p_date/($D)::date/g; s/p_sport/null::sport/g")" | head -60
echo '```'
echo
echo "## Indexes on the tables read"
echo '```'
q "select tablename || ': ' || indexdef from pg_indexes where tablename in ('bookings', 'blocks', 'courts', 'price_rules') order by 1"
echo '```'
} >> "$OUT"
$PSQL -q -d postgres -c "drop database if exists $T" >/dev/null
cat "$OUT"
