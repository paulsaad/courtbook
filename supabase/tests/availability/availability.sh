#!/usr/bin/env bash
# 0129 availability (campaign §6): one rule, smaller answers. On a scratch copy of courtbook_test. LOCAL / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/availability/availability.sh
# The reference is club_day_slots AS IT IS BEFORE 0129 (0078), computed on the same data before 0129 is applied.
#   CONTROL=drift   day_free_runs ignores blocks after 0129: A1 must FAIL (the equivalence check sees the drift)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_availability; status=0; n=0
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_availability" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }
has() { n=$((n + 1)); if echo "$2" | grep -q -- "$3"; then echo "ok   $1"; else echo "FAIL $1: wanted '$3' in [$2]"; status=1; fi; }
# The reference is club_day_slots exactly as before 0129: the 0078 text with 0100's sport/alias search clause (the same
# replacement 0100 makes), created here as zz_ref_club_day_slots, whatever courtbook_test was built from.
awk '/^CREATE OR REPLACE FUNCTION public.club_day_slots/{p=1} p{print} p&&/^end \$function\$;/{exit}' supabase/migrations/0078_hide_demo_clubs.sql \
  | sed "s/public.club_day_slots(/public.zz_ref_club_day_slots(/" \
  | sed "s/tw.name_ar like '%' || q || '%')/tw.name_ar like '%' || q || '%' or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active and (s2.name_en ilike '%' || q || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q || '%'))))/" \
  | $PSQL -q -d $T -X -v ON_ERROR_STOP=1 >/dev/null || exit 2
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -v clubs=12 -v first=1 -f supabase/tests/availability/synthetic.sql >/dev/null || exit 2
# the reference: today .. +3; all sports, padel, and three searches (a town, a sport alias, nothing)
REFQ="select d.day, sp.s, qq.q, r.*, row_number() over () rn
     from generate_series(current_date, current_date + 3, interval '1 day') d(day), (values (null::sport), ('padel'::sport)) sp(s),
          (values (null::text), ('Synth 000'), ('squa'), ('nothing-matches')) qq(q),"
q "create table zz_ref as $REFQ lateral zz_ref_club_day_slots(d.day::date, sp.s, null, null, qq.q) r" >/dev/null
expect "A0 the reference has slots (and occupancy) to compare" "$(q "select (select count(*) > 500 from zz_ref) and (select count(*) > 100 from bookings b join clubs c on c.id = b.club_id where c.slug like 'synth-%')")" "t"
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f supabase/migrations/0129_availability_api.sql >/dev/null || exit 2
if [ "${CONTROL:-}" = drift ]; then
  awk '/^create or replace function day_free_runs/{p=1} p{print} p&&/^\$\$;/{exit}' supabase/migrations/0129_availability_api.sql \
    | sed 's/and x.start_at < (select max(t) from st2)/and false and x.start_at < (select max(t) from st2)/' \
    | $PSQL -q -d $T -X -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL drift: blocks ignored by day_free_runs"
elif [ -n "${CONTROL:-}" ]; then echo "unknown CONTROL"; exit 2; fi
q "create table zz_new as $REFQ lateral club_day_slots(d.day::date, sp.s, null, null, qq.q) r" >/dev/null
COLS="day, s, q, club_id, club_name, slug, town, district, price_from, sports, slot_minutes, min_minutes, max_minutes, service_fee_usd, hold_minutes, cancel_cutoff_hours, timezone, court_id, court_name, court_sport, start_at, free_minutes, is_demo"
expect "A1 club_day_slots after 0129 returns exactly the same rows as before (4 days x 2 sport filters x 4 searches, every column)" \
  "$(q "select (select count(*) from (select $COLS from zz_ref except all select $COLS from zz_new) a) || '/' || (select count(*) from (select $COLS from zz_new except all select $COLS from zz_ref) b) || '/' || (select count(*) from zz_new)")" \
  "0/0/$(q "select count(*) from zz_ref")"
expect "A2 ... in the same club order, each court's starts together and in time order" \
  "$(q "select count(*) from (select day, s, club_id, court_id, start_at, rn - lag(rn) over (partition by day, s, q, club_id, court_id order by start_at) gap from zz_new) x where gap is not null and gap <> 1")/$(q "select string_agg(slug, ',' order by f) from (select slug, min(rn) f from zz_new where day = current_date + 1 and s is null and q is null group by slug) x")" \
  "0/$(q "select string_agg(slug, ',' order by f) from (select slug, min(rn) f from zz_ref where day = current_date + 1 and s is null and q is null group by slug) x")"
C1=$(q "select id from clubs where slug = 'synth-1'")
expect "A3 club_slots for one club = that club's rows of club_day_slots" \
  "$(q "select count(*) from (select court_id, start_at, free_minutes from club_slots('$C1', current_date + 1) except all select court_id, start_at, free_minutes from zz_new where club_id = '$C1' and day = current_date + 1 and s is null and q is null) a")/$(q "select count(*) from club_slots('$C1', current_date + 1)")" \
  "0/$(q "select count(*) from zz_new where club_id = '$C1' and day = current_date + 1 and s is null and q is null")"
expect "A4 club_day_summary agrees with the slots (starts, courts, first start, longest run) for every club" \
  "$(q "select count(*) from club_day_summary(current_date + 1, null, null, null, null, 100, 0) m
        full join (select club_id, count(*) n, count(distinct court_id) k, min(start_at) f, max(free_minutes) l from zz_new where day = current_date + 1 and s is null and q is null group by club_id) z on z.club_id = m.club_id
        where m.club_id is null or (m.free_starts, m.courts_free, m.first_free_at, m.longest_free_minutes) is distinct from (coalesce(z.n, 0)::int, coalesce(z.k, 0)::int, z.f, coalesce(z.l, 0)::int)")" "0"
expect "A5 paging: pages of 5 cover every club once; total_clubs on every row; at most 100 per page" \
  "$(q "select count(distinct club_id) || '/' || count(*) || '/' || min(total_clubs) || '/' || max(total_clubs) from (select * from club_day_summary(current_date + 1, null, null, null, null, 5, 0) union all select * from club_day_summary(current_date + 1, null, null, null, null, 5, 5) union all select * from club_day_summary(current_date + 1, null, null, null, null, 5, 10) union all select * from club_day_summary(current_date + 1, null, null, null, null, 5, 15)) x")/$(q "select count(*) from club_day_summary(current_date + 1, null, null, null, null, 100000, 0)")" \
  "$(q "select n || '/' || n || '/' || n || '/' || n from (select count(*) n from club_day_summary(current_date + 1, null, null, null, null, 100, 0)) x")/$(q "select least(count(*), 100) from club_day_summary(current_date + 1, null, null, null, null, 100, 0)")"
expect "A6 sport filter: a club without that sport is not listed; padel starts only on padel courts" \
  "$(q "select count(*) from club_day_summary(current_date + 1, 'squash', null, null, null, 100, 0) m where not exists (select 1 from courts k where k.club_id = m.club_id and k.active and k.sport = 'squash')")/$(q "select count(*) from club_slots('$C1', current_date + 1, 'padel') r join courts k on k.id = r.court_id where k.sport <> 'padel'")" "0/0"
# privacy: courts and times only
expect "A7 no answer carries a person, a booking, money paid or a note (columns)" \
  "$(q "select count(*) from (select unnest(proargnames) a from pg_proc where proname in ('club_slots', 'club_day_summary', 'quote_prices')) x where a ~* '(player|guest|name_of|phone|email|booking_id|payment|note|reason|created_by|profile)'")" "0"
has "A7b ... and no value of the occupying bookings appears in the answers" \
  "$(q "select position('Synthetic Guest Name' in (select coalesce(string_agg(row_to_json(r)::text, ''), '') from club_slots('$C1', current_date + 1) r) || (select coalesce(string_agg(row_to_json(m)::text, ''), '') from club_day_summary(current_date + 1) m))")" "^0$"
# visibility and grants
q "update clubs set is_demo = true where id = '$C1'" >/dev/null
expect "A8 a demo club stays hidden from visitors when demo clubs are hidden (as club_day_slots)" \
  "$(q "set role anon; select count(*) from club_day_summary(current_date + 1, null, null, null, null, 100, 0) where club_id = '$C1'")/$(q "set role anon; select count(*) from club_day_slots(current_date + 1) where club_id = '$C1'")/$(q "set role anon; select club_slots('$C1', current_date + 1)" | grep -o club_not_found)" \
  "$( [ "$(q "select demo_clubs_hidden()")" = t ] && echo "0/0/club_not_found" || echo "1/$(q "select count(*) from zz_new where club_id = '$C1' and day = current_date + 1 and s is null and q is null")/")"
q "update clubs set is_demo = false where id = '$C1'" >/dev/null
has "A9 the internal rule is not callable by visitors or players" "$(q "set role anon; select * from day_free_runs('$C1', current_date + 1)")$(q "set role authenticated; select * from day_free_runs('$C1', current_date + 1)")" "permission denied.*permission denied"
expect "A10 visitors may call the three public reads" "$(q "select has_function_privilege('anon', 'club_slots(uuid,date,sport)', 'execute') and has_function_privilege('anon', 'club_day_summary(date,sport,text,text,text,int,int,uuid)', 'execute') and has_function_privilege('anon', 'quote_prices(jsonb)', 'execute')")" "t"
expect "A11 outside the booking window: nothing; an unknown club: club_not_found" "$(q "select count(*) from club_slots('$C1', current_date + 40)")/$(q "select club_slots(gen_random_uuid(), current_date)" | grep -o club_not_found)" "0/club_not_found"
# prices: one implementation
ITEMS=$(q "select jsonb_agg(jsonb_build_object('court', court_id, 'start', start_at, 'end', start_at + make_interval(mins => least(free_minutes, 90)))) from (select * from club_slots('$C1', current_date + 1) limit 40) x")
expect "A12 quote_prices = quote_price for every item (40 items, one call)" \
  "$(q "select count(*) from quote_prices('$ITEMS'::jsonb) p where p.error is not null or p.price is distinct from quote_price(p.court_id, p.start_at, p.end_at)")/$(q "select count(*) from quote_prices('$ITEMS'::jsonb)")" "0/40"
expect "A13 a bad item answers its own error (and no values of another item), the others are priced; never an internal error text" \
  "$(q "select string_agg(coalesce(error, 'ok') || case when error = 'bad_item' and (court_id, start_at, end_at) is not null then '+leak' else '' end, ',' order by start_at nulls first) from quote_prices(jsonb_build_array(jsonb_build_object('court', gen_random_uuid(), 'start', now(), 'end', now() + interval '1 hour'), jsonb_build_object('court', 'not-a-uuid', 'start', 'x', 'end', 'y'), ('$ITEMS'::jsonb)->0))")" "bad_item,court_not_found,ok"
has "A14 more than 400 items are refused" "$(q "select count(*) from quote_prices((select jsonb_agg(jsonb_build_object('court', gen_random_uuid())) from generate_series(1, 401)))")" "too_many_items"
# stale answers can never book: the transaction re-checks
F=$(q "select court_id || '|' || start_at from club_slots('$C1', current_date + 2) limit 1")
q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, price_usd, fee_usd) values ('$C1', '$(echo $F | cut -d'|' -f1)', '$(echo $F | cut -d'|' -f2)', '$(echo $F | cut -d'|' -f2)'::timestamptz + interval '1 hour', 'confirmed', 'staff', 'zz', 20, 0)" >/dev/null
has "A15 a start shown as free, then taken by someone else: booking it is refused (slot_taken), never a double booking" \
  "$(q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, price_usd, fee_usd) values ('$C1', '$(echo $F | cut -d'|' -f1)', '$(echo $F | cut -d'|' -f2)', '$(echo $F | cut -d'|' -f2)'::timestamptz + interval '1 hour', 'confirmed', 'staff', 'zz2', 20, 0)")" "no_double_booking"
expect "A16 ... and the next read no longer shows it" "$(q "select count(*) from club_slots('$C1', current_date + 2) where court_id = '$(echo $F | cut -d'|' -f1)' and start_at = '$(echo $F | cut -d'|' -f2)'")" "0"
echo "$n checks, status $status"
exit $status
