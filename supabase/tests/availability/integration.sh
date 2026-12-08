#!/usr/bin/env bash
# WS2 (campaign 7 Dec): the paged availability reads as the website and the app use them, on 10, 50, 100 and 500
# synthetic clubs. On a scratch copy of courtbook_test with 0129 applied. LOCAL / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/availability/integration.sh
#   CONTROL=offset   the website pages by offset instead of the keyset cursor: B4b and B4d must FAIL
# B15 is the safety proof: on a club day with every kind of occupancy, EVERY start and length on the grid is tried
# through book_at_desk (each attempt rolled back); a booking succeeds exactly when the reads show that start free for
# that long. The reads are never consulted by booking: it re-checks in its own transaction.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_avint; status=0; n=0
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_avint" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1 | grep -v '^CONTEXT:' | sed 's/^.*ERROR:  //'; }
anon() { q "set role anon; $1"; }
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1"; echo "     wanted [$3]"; echo "     got    [$2]"; status=1; fi; }
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f supabase/migrations/0129_availability_api.sql >/dev/null || exit 2
synth() { $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -v clubs="$1" -v first="$2" -f supabase/tests/availability/synthetic.sql >/dev/null || exit 2; }
D1="current_date + 1"
ALL="select array_to_string(array_agg(club_id::text order by rn), ',') from (select club_id, row_number() over () rn from club_day_summary($D1, null, null, null, null, 100, 0)) x"
# the full list, unpaged (the definition of the order), as visitors see it, for any filter
full() { q "select coalesce(string_agg(id::text, ',' order by gso, dso, name, id), '') from (
  select cl.id, coalesce(g.sort_order, 2147483647) gso, coalesce(d.sort_order, 2147483647) dso, cl.name from clubs cl
  left join towns tw on tw.id = cl.town_id left join districts d on d.code = tw.district_code left join governorates g on g.code = d.governorate_code
  where cl.active and (not cl.is_demo or not demo_clubs_hidden()) $1) x"; }
# walk every page with the keyset cursor (or offset, for the control): the clubs in order, joined by commas
walk() {   # page size, filter args (sport, gov, district, query as SQL literals)
  local size=$1 args=${2:-"null, null, null, null"} after=null out="" page last i=0
  while :; do
    if [ "${CONTROL:-}" = offset ]; then page=$(anon "select string_agg(club_id::text, ',' order by rn) from (select club_id, row_number() over () rn from club_day_summary($D1, $args, $size, $((i * size)))) x")
    else page=$(anon "select string_agg(club_id::text, ',' order by rn) from (select club_id, row_number() over () rn from club_day_summary($D1, $args, $size, 0, $after)) x"); fi
    [ -z "$page" ] && break
    out="${out:+$out,}$page"; last=${page##*,}; after="'$last'"; i=$((i + 1))
    [ $i -gt 600 ] && break
  done
  echo "$out"
}
dups() { echo "$1" | tr ',' '\n' | sort | uniq -d | grep -c .; }

# ------------------------------------------------------------------ B1–B3 pages at 10, 50, 100 and 500 clubs
synth 10 1
for size in 10 50 100 500; do
  have=$(q "select count(*) from clubs where slug like 'synth-%'"); [ "$have" -lt "$size" ] && synth $((size - have)) $((have + 1))
  ref=$(full "")
  for p in 1 7 50 100; do
    [ $p = 1 ] && [ $size -gt 50 ] && continue   # one club a page: 10 and 50 only (it is the same code path)
    got=$(walk $p)
    expect "B1 $size clubs, pages of $p: every club exactly once, in the list's order" "$(dups "$got")|$got" "0|$ref"
  done
done
expect "B2 limits: none = 50, 0 = 1, 1000 = 100; past the end: nothing" \
  "$(anon "select count(*) from club_day_summary($D1)")/$(anon "select count(*) from club_day_summary($D1, null, null, null, null, 0)")/$(anon "select count(*) from club_day_summary($D1, null, null, null, null, 1000)")/$(anon "select count(*) from club_day_summary($D1, null, null, null, null, 50, 100000)")" "50/1/100/0"
expect "B2b total_clubs is the whole list's size on every page, whatever the page" \
  "$(anon "select count(distinct total_clubs) || ':' || min(total_clubs) from (select total_clubs from club_day_summary($D1, null, null, null, null, 100, 0) union all select total_clubs from club_day_summary($D1, null, null, null, null, 7, 0, (select id from clubs where slug = 'synth-300'))) x")" \
  "1:$(full "" | tr ',' '\n' | grep -c .)"
expect "B3 the same request twice: the same order" "$(q "$ALL")" "$(q "$ALL")"
# ties: two clubs with the same name in the same place are ordered by id, on both sides of a page boundary
q "insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active)
   select 'AAA Twin', 'zz-twin-' || n, 'Asia/Beirut', 30, '08:00', '22:00', 60, 120, 14, 6, 'at_desk', true from generate_series(1, 3) n" >/dev/null
t1=$(walk 1 | tr ',' '\n' | head -5 | tr '\n' ',')
expect "B3b three clubs with one name: ordered by id, each once, across one-club pages" "$t1" "$(full "" | tr ',' '\n' | head -5 | tr '\n' ',')"

# ------------------------------------------------------------------ B4 a club published or unpublished between two pages
FIRST5=$(anon "select string_agg(club_id::text, ',' order by rn) from (select club_id, row_number() over () rn from club_day_summary($D1, null, null, null, null, 5, 0)) x")
LAST=${FIRST5##*,}; GONE=$(echo "$FIRST5" | cut -d, -f2)
EXPECT6=$(full "" | tr ',' '\n' | sed -n 6p)
q "update clubs set active = false where id = '$GONE'" >/dev/null
off=$(anon "select club_id from club_day_summary($D1, null, null, null, null, 5, 5) limit 1"); key=$(anon "select club_id from club_day_summary($D1, null, null, null, null, 5, 0, '$LAST') limit 1")
expect "B4a offset paging (old callers): a club unpublished on page 1 makes the first club of page 2 disappear (demonstrated)" "$([ "$off" != "$EXPECT6" ] && echo missed)" "missed"
[ "${CONTROL:-}" = offset ] && key=$off
expect "B4b keyset cursor: page 2 starts with the club after the last one shown; nothing is skipped" "$key" "$EXPECT6"
q "update clubs set active = true where id = '$GONE'" >/dev/null
q "insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active)
   values ('AAA First', 'zz-new-first', 'Asia/Beirut', 30, '08:00', '22:00', 60, 120, 14, 6, 'at_desk', true)" >/dev/null
off=$(anon "select club_id from club_day_summary($D1, null, null, null, null, 5, 5) limit 1"); key=$(anon "select club_id from club_day_summary($D1, null, null, null, null, 5, 0, '$LAST') limit 1")
expect "B4c offset paging: a club published ahead of the cursor makes the last club of page 1 appear again (demonstrated)" "$off" "$LAST"
[ "${CONTROL:-}" = offset ] && key=$off
expect "B4d keyset cursor: no club appears twice" "$key" "$EXPECT6"
CUR_HIDDEN=$(q "select id from clubs where slug = 'closed'")
expect "B4e a cursor club since unpublished still works (its position only; nothing of it is returned); an unknown cursor: bad_cursor" \
  "$(anon "select count(*) from club_day_summary($D1, null, null, null, null, 100, 0, '$CUR_HIDDEN') where club_id = '$CUR_HIDDEN'")/$(anon "select count(*) from club_day_summary($D1, null, null, null, null, 5, 0, gen_random_uuid())")" "0/bad_cursor"
q "delete from clubs where slug = 'zz-new-first'" >/dev/null

# ------------------------------------------------------------------ B4f–B4k §5 (7 Dec): the frozen listing order (club_day_order + club_day_summary_for)
# walk_snap <page size> <filter args> [mutation run after the first page]: the clubs returned, in order
walk_snap() {
  local size=$1 args=${2:-"null, null, null, null"} ids n i=1 out="" page
  ids=$(anon "select array_to_string(ids, ',') from club_day_order($D1, $args)"); n=$(echo "$ids" | tr ',' '\n' | grep -c .)
  while [ $i -le $n ]; do
    page=$(anon "select coalesce(string_agg(club_id::text, ',' order by rn), '') from (select club_id, row_number() over () rn from club_day_summary_for($D1, $args, (string_to_array('$ids', ',')::uuid[])[$i:$((i + size - 1))])) x")
    out="${out:+$out${page:+,}}$page"; i=$((i + size))
    [ -n "${3:-}" ] && { eval "$3"; set -- "$1" "$2"; }
  done
  echo "$ids|$out"; }
snap=$(walk_snap 7); ids=${snap%%|*}; got=${snap#*|}
expect "B4f nothing changes: the frozen order is the list's order, and the pages return exactly it" "$ids|$(dups "$got")" "$(full "")|0"
expect "B4f2 ... and it is what keyset paging returns" "$got" "$(walk 7)"
# while the list is being read (after its first page): a club not yet shown is renamed to sort FIRST, the club shown last
# on page 1 (the keyset cursor) is renamed to sort LAST, another is moved to Akkar, one not yet shown is unpublished,
# and a new club is published ahead of everything
ORDER=$(full ""); P1LAST=$(echo "$ORDER" | cut -d, -f7); LATE=$(echo "$ORDER" | cut -d, -f20); MOVED=$(echo "$ORDER" | cut -d, -f12); HIDE=$(echo "$ORDER" | cut -d, -f30)
mutate() { q "update clubs set name = 'AAAA Renamed first' where id = '$LATE'; update clubs set name = 'zzzz Renamed last' where id = '$P1LAST';
              update clubs set town_id = (select t.id from towns t where t.district_code = 'akkar' order by t.name_en limit 1) where id = '$MOVED';
              update clubs set active = false where id = '$HIDE';
              insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active)
              values ('AAAA Brand new', 'zz-snap-new', 'Asia/Beirut', 30, '08:00', '22:00', 60, 120, 14, 6, 'at_desk', true)" >/dev/null; }
undo_mutate() { q "delete from clubs where slug = 'zz-snap-new'; update clubs set active = true where id = '$HIDE'" >/dev/null; }
NAMES=$(q "select string_agg(id || '=' || name || '=' || coalesce(town_id::text, ''), ';') from clubs where id in ('$LATE', '$P1LAST', '$MOVED')")
restore() { for kv in $(echo "$NAMES" | tr ' ' '_' | tr ';' ' '); do IFS== read -r i nm tw <<<"$kv"; q "update clubs set name = '$(echo "$nm" | tr '_' ' ')', town_id = $([ -n "$tw" ] && echo "'$tw'" || echo null) where id = '$i'" >/dev/null; done; undo_mutate; }
snap=$(walk_snap 7 "null, null, null, null" "mutate; MUT=done"); got=${snap#*|}
WANT=$(echo "$ORDER" | tr ',' '\n' | grep -v "^$HIDE$" | paste -sd,)
expect "B4g clubs renamed (one ahead of the cursor, the cursor club itself), moved, unpublished and added WHILE reading: every club of the listing still visible appears exactly once, in the listing's order; the unpublished one is left out; the new one waits for the next listing" \
  "$(dups "$got")|$got" "0|$WANT"
restore
# the same changes under keyset paging (p_after): what the frozen order prevents
kw() { local size=7 after=null out="" page i=0; while :; do page=$(anon "select string_agg(club_id::text, ',' order by rn) from (select club_id, row_number() over () rn from club_day_summary($D1, null, null, null, null, $size, 0, $after)) x")
  [ -z "$page" ] && break; out="${out:+$out,}$page"; after="'${page##*,}'"; i=$((i + 1)); [ $i = 1 ] && mutate; [ $i -gt 600 ] && break; done; echo "$out"; }
kgot=$(kw)
expect "B4h demonstrated: keyset paging under the same changes repeats or skips clubs (why the list now reads a frozen order)" \
  "$([ "$(dups "$kgot")" != 0 ] || ! echo "$kgot" | grep -q "$LATE" && echo "repeats_or_skips")" "repeats_or_skips"
restore
# filters: a club moved OUT of the district while the list is read is left out of the page it would have been on
DORDER=$(full "and exists (select 1 from towns t where t.id = cl.town_id and t.district_code = 'akkar')"); OUTD=$(echo "$DORDER" | cut -d, -f9)
TOWN0=$(q "select town_id from clubs where id = '$OUTD'")
snap=$(walk_snap 4 "null, null, 'akkar', null" "q \"update clubs set town_id = (select t.id from towns t where t.district_code = 'batroun' order by t.name_en limit 1) where id = '$OUTD'\" >/dev/null"); got=${snap#*|}
expect "B4i district filter: a club moved out of Akkar while reading is left out; every other Akkar club exactly once" "$(dups "$got")|$got" "0|$(echo "$DORDER" | tr ',' '\n' | grep -v "^$OUTD$" | paste -sd,)"
q "update clubs set town_id = '$TOWN0' where id = '$OUTD'" >/dev/null
expect "B4j at most 100 ids a page; a missing list is refused" \
  "$(anon "select count(*) from club_day_summary_for($D1, null, null, null, null, array(select gen_random_uuid() from generate_series(1, 101)))")/$(anon "select count(*) from club_day_summary_for($D1, null, null, null, null, null)")" "bad_ids/bad_ids"
expect "B4k ids that are not clubs, or hidden clubs, return nothing (no row, nothing of them)" \
  "$(anon "select count(*) from club_day_summary_for($D1, null, null, null, null, array[gen_random_uuid(), (select id from clubs where slug = 'closed')])")" "0"

# ------------------------------------------------------------------ B5 filters with pages
q "update clubs set town_id = (select t.id from towns t where t.district_code = 'batroun' order by t.name_en limit 1) where slug in (select 'synth-' || n from generate_series(1, 500, 7) n);
   update clubs set town_id = (select t.id from towns t where t.district_code = 'akkar' order by t.name_en limit 1) where slug in (select 'synth-' || n from generate_series(3, 500, 11) n)" >/dev/null
GOV=$(q "select governorate_code from districts where code = 'batroun'")
expect "B5a governorate filter, pages of 7 = the unpaged filtered list" "$(walk 7 "null, '$GOV', null, null")" "$(full "and exists (select 1 from towns t join districts dd on dd.code = t.district_code where t.id = cl.town_id and dd.governorate_code = '$GOV')")"
expect "B5b district filter, pages of 7" "$(walk 7 "null, null, 'akkar', null")" "$(full "and exists (select 1 from towns t where t.id = cl.town_id and t.district_code = 'akkar')")"
expect "B5c sport filter (squash), pages of 50" "$(walk 50 "'squash', null, null, null")" "$(full "and exists (select 1 from courts k where k.club_id = cl.id and k.active and k.sport = 'squash')")"
expect "B5d search 'Synth 01', pages of 7" "$(walk 7 "null, null, null, 'Synth 01'")" "$(full "and cl.name ilike '%Synth 01%'")"
expect "B5e sport and district together, pages of 3" "$(walk 3 "'tennis', null, 'batroun', null")" "$(full "and exists (select 1 from courts k where k.club_id = cl.id and k.active and k.sport = 'tennis') and exists (select 1 from towns t where t.id = cl.town_id and t.district_code = 'batroun')")"

# ------------------------------------------------------------------ B6–B14 one club, every kind of occupancy
q "insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active)
   values ('ZZ Integration', 'zz-int', 'Asia/Beirut', 30, '08:00', '14:00', 60, 120, 14, 6, 'at_desk', true);
   insert into courts (club_id, name, sport, sort, active) select id, 'I' || k, 'padel', k, true from clubs, generate_series(1, 3) k where slug = 'zz-int';
   insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select id, null, 127, '00:00', '23:59', 30, 'all' from clubs where slug = 'zz-int'" >/dev/null
Z=$(q "select id from clubs where slug = 'zz-int'"); K1=$(q "select id from courts where club_id = '$Z' and name = 'I1'"); K2=$(q "select id from courts where club_id = '$Z' and name = 'I2'"); K3=$(q "select id from courts where club_id = '$Z' and name = 'I3'")
at() { echo "(((current_date + ${2:-2})::timestamp + '$1'::time) at time zone 'Asia/Beirut')"; }
slots() { anon "select coalesce(string_agg(to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') || '=' || free_minutes, ' ' order by start_at), '') from club_slots('$Z', current_date + ${2:-2}) where court_id = '$1'"; }
expect "B6 opening hours 08:00–14:00, 60–120 min: the first start 08:00, the last 13:00, nothing outside" "$(slots $K1 | cut -d' ' -f1) $(slots $K1 | awk '{print $NF}')" "08:00=120 13:00=60"
q "insert into auth.users (id, phone) values ('5e000000-0000-4000-8000-0000000000a1', '+96170999101'), ('5e000000-0000-4000-8000-0000000000a2', '+96170999102') on conflict do nothing;
   update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', name = 'Int Player' where id::text like '5e000000-0000-4000-8000-0000000000a%'" >/dev/null
# K1: confirmed 09:00–10:00; live hold 11:00–12:00; expired hold 12:00–13:00; cancelled 13:00–14:00. K2: block 10:00–11:30.
q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, price_usd, fee_usd, hold_expires_at) values
   ('$Z', '$K1', $(at 09:00), $(at 10:00), 'confirmed', 'staff', 'zz', 30, 0, null),
   ('$Z', '$K1', $(at 11:00), $(at 12:00), 'pending', 'staff', 'zz', 30, 0, now() + interval '10 minutes'),
   ('$Z', '$K1', $(at 12:00), $(at 13:00), 'pending', 'staff', 'zz', 30, 0, now() - interval '1 minute'),
   ('$Z', '$K1', $(at 13:00), $(at 14:00), 'cancelled', 'staff', 'zz', 30, 0, null);
   insert into blocks (club_id, court_id, start_at, end_at, reason, created_by) values ('$Z', '$K2', $(at 10:00), $(at 11:30), 'maintenance', '5e000000-0000-4000-8000-000000000001')" >/dev/null
expect "B7 a confirmed booking (09–10) and a live hold (11–12) take their time; an expired hold (12–13) and a cancelled booking (13–14) do not" \
  "$(slots $K1)" "08:00=60 10:00=60 12:00=120 12:30=90 13:00=60"
expect "B8 a block (10:00–11:30) takes its time; runs stop at it" "$(slots $K2)" "08:00=120 08:30=90 09:00=60 11:30=120 12:00=120 12:30=90 13:00=60"
S=$(anon "select free_starts || '/' || start_times || '/' || courts_free || '/' || to_char(first_free_at at time zone 'Asia/Beirut', 'HH24:MI') || '/' || longest_free_minutes || '/' || array_to_string(array(select to_char(x at time zone 'Asia/Beirut', 'HH24:MI') from unnest(first_starts) x), ' ') from club_day_summary(current_date + 2, null, null, null, 'ZZ Integration')")
expect "B9 the summary agrees with the slots: starts, distinct times, courts, first, longest, first three times" "$S" \
  "$(anon "select count(*) || '/' || count(distinct start_at) || '/' || count(distinct court_id) || '/' || to_char(min(start_at) at time zone 'Asia/Beirut', 'HH24:MI') || '/' || max(free_minutes) from club_slots('$Z', current_date + 2)")/$(anon "select string_agg(t, ' ' order by t) from (select distinct to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') t from club_slots('$Z', current_date + 2) order by 1 limit 3) x")"
q "insert into blocks (club_id, court_id, start_at, end_at, reason, created_by) select '$Z', id, $(at 08:00 3), $(at 14:00 3), 'closed', '5e000000-0000-4000-8000-000000000001' from courts where club_id = '$Z'" >/dev/null
expect "B10 a club with nothing free that day is still listed, with nothing free (the list shows it as such)" \
  "$(anon "select free_starts || '/' || start_times || '/' || coalesce(first_free_at::text, 'none') || '/' || cardinality(first_starts) from club_day_summary(current_date + 3, null, null, null, 'ZZ Integration')")/$(anon "select count(*) from club_slots('$Z', current_date + 3)")" "0/0/none/0/0"
# 8 Dec: the window is the club's (Beirut) days; between 22:00 and 24:00 UTC the server's current_date is still yesterday there
expect "B11 dates: yesterday and past the window give nothing; today has no start in the past; the last day of the window is listed" \
  "$(anon "select count(*) from club_day_summary((now() at time zone 'Asia/Beirut')::date - 1, null, null, null, 'ZZ Integration')")/$(anon "select count(*) from club_day_summary((now() at time zone 'Asia/Beirut')::date + 15, null, null, null, 'ZZ Integration')")/$(anon "select count(*) from club_slots('$Z', (now() at time zone 'Asia/Beirut')::date) where start_at <= now()")/$(anon "select count(*) from club_day_summary((now() at time zone 'Asia/Beirut')::date + 14, null, null, null, 'ZZ Integration')")" "0/0/0/1"
q "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$Z', '$K3', 127, '08:00', '14:00', 45, 'new')" >/dev/null
expect "B12 a price changed: quote_prices and the list's 'from' price follow at once (no cache)" \
  "$(anon "select price from quote_prices(jsonb_build_array(jsonb_build_object('court', '$K3', 'start', $(at 08:00), 'end', $(at 09:00))))")/$(anon "select price from quote_prices(jsonb_build_array(jsonb_build_object('court', '$K1', 'start', $(at 08:00), 'end', $(at 09:00))))")/$(anon "select price_from from club_day_summary(current_date + 2, null, null, null, 'ZZ Integration')")" \
  "45.00/30.00/30.00"
q "update clubs set active = false where id = '$Z'" >/dev/null
expect "B13 an unpublished club: not listed, its slots and prices refused" \
  "$(anon "select count(*) from club_day_summary(current_date + 2, null, null, null, 'ZZ Integration')")/$(anon "select count(*) from club_slots('$Z', current_date + 2)")/$(anon "select error from quote_prices(jsonb_build_array(jsonb_build_object('court', '$K1', 'start', $(at 08:00), 'end', $(at 09:00))))")" \
  "0/club_not_found/club_not_found"
q "update clubs set active = true where id = '$Z'" >/dev/null
q "update clubs set is_demo = true where id = '$Z'" >/dev/null
hidden=$(q "select demo_clubs_hidden()")
expect "B14 a demo club while demo clubs are hidden: not listed and not readable by visitors (shown when demo clubs are shown)" \
  "$(anon "select count(*) from club_day_summary(current_date + 2, null, null, null, 'ZZ Integration')")" "$([ "$hidden" = t ] && echo 0 || echo 1)"
q "update clubs set is_demo = false where id = '$Z'" >/dev/null

# ------------------------------------------------------------------ B15 the reads cannot let anyone book what is not free
# every court × every grid start × every allowed length, booked through book_at_desk as a player and rolled back
q "create table zz_try (court uuid, s timestamptz, mins int, booked boolean, why text); grant all on zz_try to authenticated" >/dev/null
q "create table zz_free as select * from club_slots('$Z', current_date + 2)" >/dev/null
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
begin;
select set_config('request.jwt.claim.sub', '5e000000-0000-4000-8000-0000000000a1', true);
set local role authenticated;
do \$\$ declare r record; begin
  for r in select k.id court, s, m from courts k,
             generate_series($(at 07:00), $(at 14:30), interval '30 minutes') s, generate_series(60, 150, 30) m
           where k.club_id = '$Z' loop
    begin
      perform t_book_at_desk(r.court, r.s, r.s + make_interval(mins => r.m), gen_random_uuid());
      raise exception 'zz_booked';
    exception when others then
      insert into zz_try values (r.court, r.s, r.m, sqlerrm = 'zz_booked', case when sqlerrm = 'zz_booked' then null else sqlerrm end);
    end;
  end loop;
end \$\$;
commit;
SQL
expect "B15a $(q "select count(*) from zz_try") attempts: booked exactly when the reads show that start free for at least that long, on that court" \
  "$(q "select count(*) from zz_try t where t.booked <> exists (select 1 from zz_free f where f.court_id = t.court and f.start_at = t.s and f.free_minutes >= t.mins and t.mins between 60 and 120)")" "0"
expect "B15b ... some were booked and many refused (the occupancy above, the hours, the lengths): the proof is not vacuous" \
  "$(q "select (count(*) filter (where booked) > 20 and count(*) filter (where not booked) > 50)::text || '/' || (select string_agg(distinct why, ',' order by why) from zz_try where not booked) from zz_try")" \
  "true/$(q "select string_agg(distinct why, ',' order by why) from zz_try where not booked")"
expect "B15c nothing was left behind: no booking from the attempts" "$(q "select count(*) from bookings where club_id = '$Z' and created_by = '5e000000-0000-4000-8000-0000000000a1'")" "0"
F=$(anon "select court_id || '|' || start_at from club_slots('$Z', current_date + 2) where free_minutes >= 60 order by start_at limit 1")
q "insert into blocks (club_id, court_id, start_at, end_at, reason, created_by) values ('$Z', '${F%%|*}', '${F#*|}', '${F#*|}'::timestamptz + interval '1 hour', 'late block', '5e000000-0000-4000-8000-000000000001')" >/dev/null
r=$(q "begin; select set_config('request.jwt.claim.sub', '5e000000-0000-4000-8000-0000000000a2', true); set local role authenticated; select t_book_at_desk('${F%%|*}', '${F#*|}', '${F#*|}'::timestamptz + interval '1 hour', gen_random_uuid()); rollback;" | grep -vE '^(PL/pgSQL function |SQL statement |[[:space:]]|5e000000-)|^$' | head -1)   # the error line itself: 0133's door and (9 Dec, WS9) the accepted-price path add context lines after it
expect "B15d a start read as free, then blocked by the club: booking it is refused ($r), and the next read no longer shows it" \
  "$(echo "$r" | grep -qiE 'block|taken|closed' && echo refused || echo "$r")/$(anon "select count(*) from club_slots('$Z', current_date + 2) where court_id = '${F%%|*}' and start_at = '${F#*|}'")" "refused/0"

echo "$n checks, status $status"
exit $status
