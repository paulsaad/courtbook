-- MatchSlot staging, READ ONLY (one SELECT; it changes nothing). Census of every public table, for the 0.8.0 device
-- fixtures: run it BEFORE retire and AFTER remove, and download both results as CSV for Main to compare.
-- fixture_rows: rows naming a fixture account, club or court, or a booking or game of theirs (must be 0 after remove).
-- other_rows / other_hash: every other row, and a fingerprint of their full contents (must be unchanged).
-- No row content is printed.
with rx as (
  select 'de0(0000[a-e]|000c[12]|00[1-3]c[12])-0000-4000-8000-0000000000(d[a-e]|c[12])'
         || coalesce('|' || (select string_agg(id::text, '|') from (
              select b.id from bookings b where b.club_id::text ~ '^de0000c[12]-0000-4000-8000-0000000000c[12]$'
                 or b.player_id::text ~ '^de00000[a-e]-0000-4000-8000-0000000000d[a-e]$' or b.created_by::text ~ '^de00000[a-e]-0000-4000-8000-0000000000d[a-e]$'
              union select m.id from matches m where m.organizer_id::text ~ '^de00000[a-e]-0000-4000-8000-0000000000d[a-e]$'
                 or m.club_id::text ~ '^de0000c[12]-0000-4000-8000-0000000000c[12]$') i), '') as p)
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
