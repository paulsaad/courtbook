#!/usr/bin/env bash
# WP-M15 (Main, 20 Dec): the eventual production migration, rehearsed LOCALLY on a disposable database.
# Production is recorded at 0093 (pilot). This builds a database at exactly 0093 (Supabase shim + 0001..0093 + seed),
# loads data shaped like a small live pilot (players, a club with courts, past and future bookings, games, chat), then
# applies every later migration in file order, one transaction each, timing it and stopping at the first failure.
# After the last one it checks that no booking was lost or changed and that no active bookings overlap.
# It never connects anywhere but the local server, and refuses a database name that is not prod_reh_*.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> bash supabase/tests/promotion/prod_0093_to_int.sh
set -u
cd "$(dirname "$0")/../../.." || exit 2
DB=prod_reh_0093; [[ $DB == prod_reh_* ]] || exit 2
P() { psql -X -q -d "$DB" -v ON_ERROR_STOP=1 "$@"; }
q() { psql -X -At -d "$DB" -c "$1"; }
psql -q -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null || exit 2
P -f supabase/tests/supabase_shim.sql >/dev/null || { echo "shim failed"; exit 1; }
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f" | cut -c1-4); [ "$((10#$n))" -le 93 ] || continue
  P -1 -f "$f" >/dev/null 2>/tmp/prod_reh.err || { echo "base: $f failed"; head -3 /tmp/prod_reh.err; exit 1; }
done
P -f supabase/seed.sql >/dev/null 2>&1 || true
echo "base at 0093: $(q "select count(*) from pg_tables where schemaname = 'public'") tables"

# data like a small pilot: 300 players, the seeded club's courts, 2,000 bookings over -60..+14 days, 120 games, chat
P <<'SQL' >/dev/null
insert into auth.users (id, email) select ('5e000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'p' || g || '@pilot.test' from generate_series(1, 300) g on conflict do nothing;
insert into profiles (id, name, phone) select ('5e000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Player ' || g, '+9617' || lpad(g::text, 7, '0') from generate_series(1, 300) g
  on conflict (id) do update set name = excluded.name, phone = excluded.phone;
SQL
q "alter table bookings disable trigger user" >/dev/null   # load history as it would exist; triggers are not under test here
P <<'SQL' >/dev/null
with c as (select k.id court_id, k.club_id, row_number() over (order by k.id) rn from courts k),
     s as (select g, (date_trunc('hour', now()) - interval '60 days' + (g * interval '53 minutes')) t from generate_series(1, 2000) g)
insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, price_usd, created_by)
select c.club_id, c.court_id, ('5e000000-0000-4000-8000-' || lpad((1 + s.g % 300)::text, 12, '0'))::uuid,
       (case when s.g % 9 = 0 then 'cancelled' else 'confirmed' end)::booking_status, 'app', s.t, s.t + interval '60 minutes', 20,
       ('5e000000-0000-4000-8000-' || lpad((1 + s.g % 300)::text, 12, '0'))::uuid
from s join c on c.rn = 1 + s.g % (select count(*) from courts)
where s.t < now() + interval '14 days'
on conflict do nothing;
SQL
q "alter table bookings enable trigger user" >/dev/null
P <<'SQL' >/dev/null 2>&1
insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed)
select (select id from clubs limit 1), 'padel', ('5e000000-0000-4000-8000-' || lpad((1 + g % 300)::text, 12, '0'))::uuid,
       now() + (g - 60) * interval '1 day' / 4, now() + (g - 60) * interval '1 day' / 4 + interval '90 minutes', 3
from generate_series(1, 120) g;
SQL
BK0=$(q "select count(*) || '/' || md5(string_agg(id::text || status::text || start_at::text || end_at::text || coalesce(player_id::text, ''), ',' order by id)) from bookings")
echo "data: $(q "select count(*) from bookings") bookings, $(q "select count(*) from matches") games, $(q "select count(*) from profiles") profiles"

FAIL=0; TOTAL=0; SLOW=""
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f" | cut -c1-4); [ "$((10#$n))" -gt 93 ] || continue
  TOTAL=$((TOTAL + 1)); t0=$(date +%s%N)
  if ! P -1 -f "$f" >/dev/null 2>/tmp/prod_reh.err; then
    echo "STOP  $(basename "$f") failed on a database coming from 0093:"; grep -m3 -E "ERROR|DETAIL|HINT" /tmp/prod_reh.err | sed 's/^/        /'; FAIL=1; break
  fi
  ms=$(( ($(date +%s%N) - t0) / 1000000 )); [ "$ms" -gt 2000 ] && SLOW="$SLOW $(basename "$f" .sql)=${ms}ms"
done
echo "applied $((TOTAL - FAIL)) of the migrations after 0093 (last: $(basename "$f"))"
[ -n "$SLOW" ] && echo "slow (over 2 s here):$SLOW"
[ "$FAIL" = 0 ] || exit 1
BK1=$(q "select count(*) || '/' || md5(string_agg(id::text || status::text || start_at::text || end_at::text || coalesce(player_id::text, ''), ',' order by id)) from bookings")
OV=$(q "select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period where a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending')")
echo "bookings before/after: ${BK0%%/*}/${BK1%%/*}, identical: $([ "$BK0" = "$BK1" ] && echo yes || echo NO); overlaps: $OV"
[ "$BK0" = "$BK1" ] && [ "$OV" = 0 ] && echo "PROD REHEARSAL 0093 -> $(basename "$f" .sql): PASS" || { echo "PROD REHEARSAL: FAIL"; exit 1; }
