-- MatchSlot staging, READ ONLY (one SELECT; it changes nothing). Census of every public table for the 0.9.0 club
-- fixture dfx-090-club.1: run it BEFORE the first load and AFTER each retirement, download both results as CSV for Main.
-- fixture_rows: rows naming a fixture sign-in (df09GG00-…), a fixture club (fixture_generation dfx-090-club.1-g…), one of
--   their courts, or a booking or game of theirs. After retirement these do NOT all go: clubs stay (hidden), ledger and
--   drawer rows stay (append-only by design, WS6); sign-ins and sessions go (auth tables, not counted here).
-- other_rows / other_hash: every other row and a fingerprint of their full contents: must be IDENTICAL before and after.
-- No row content is printed.
with ids as (
  select c.id::text from clubs c where c.fixture_generation like 'dfx-090-club.1-g%'
  union select k.id::text from courts k join clubs c on c.id = k.club_id where c.fixture_generation like 'dfx-090-club.1-g%'
  union select b.id::text from bookings b join clubs c on c.id = b.club_id where c.fixture_generation like 'dfx-090-club.1-g%'
  union select m.id::text from matches m join clubs c on c.id = m.club_id where c.fixture_generation like 'dfx-090-club.1-g%'),
rx as (select 'df09[0-9]{2}00-0000-4000-8000-0000000000[0-9]{2}' || coalesce('|' || (select string_agg(id, '|') from ids), '') as p)
select t.relname as "table",
       (xpath('/row/f/text()', x))[1]::text::bigint as fixture_rows,
       (xpath('/row/o/text()', x))[1]::text::bigint as other_rows,
       coalesce(left((xpath('/row/h/text()', x))[1]::text, 12), '-') as other_hash
  from rx, pg_class t join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
  cross join lateral query_to_xml(format(
    'select count(*) filter (where r.j ~ %1$L) as f, count(*) filter (where r.j !~ %1$L) as o,
            md5(string_agg(md5(r.j), '''' order by md5(r.j)) filter (where r.j !~ %1$L)) as h
       from (select to_jsonb(x)::text as j from public.%2$I x) r', rx.p, t.relname), false, true, '') as x
 where t.relkind in ('r', 'p')
 order by 1;
