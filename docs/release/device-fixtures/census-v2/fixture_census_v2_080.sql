-- MatchSlot staging, READ ONLY (one SELECT; it changes nothing; no row content is printed). Fixture census v2 for the
-- 0.8.0 device fixtures (dfx-080). Download the result as CSV; compare two of them with compare_census_v2.py.
-- v2 (13 Dec, WS1): fixture ownership is TRANSITIVE (a row naming any id of a fixture-owned row is fixture-owned), and
-- rows the schedule is allowed to change are listed separately (heartbeat columns ignored; retention rows by hash and
-- age), so a lost real row is told apart from normal expiry. Kinds: M meta, T per table, R per retention row.
with recursive
seed(rx) as (values ('de0(0000[a-e]|000c[12]|00[1-3]c[12])-0000-4000-8000-0000000000(d[a-e]|c[12])')),
-- ---- everything below this line is identical in every census v2 file (a test checks it) ----
-- every row of every public table, as JSON text, with its own id when that id is a uuid
rows_ as materialized (
  select t.relname::text as tbl, r.j,
         case when (r.j::jsonb ->> 'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then r.j::jsonb ->> 'id' end as own
    from pg_class t join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
   cross join lateral xmltable('/w/row' passing xmlelement(name w,
           query_to_xml(format('select to_jsonb(x)::text as j from public.%I x', t.relname), true, true, ''))
         columns j text path 'j') r
   where t.relkind in ('r', 'p')),
-- transitive fixture ownership: a row naming a seed, or naming the id of a row already in the set, joins the set
-- (follows every uuid reference, with or without a foreign key: marks, notices, reports, ledgers)
fx(id) as (
  select r.own from rows_ r, seed s where r.own is not null and r.j ~ s.rx
  union
  select r.own from rows_ r join fx on strpos(r.j, fx.id) > 0 where r.own is not null),
fxrx as (select coalesce(string_agg(id, '|'), '^$never') as p from (select distinct id from fx) z),
-- rows the schedule may change without anyone deleting real data (deployed 0124/0135 push_maintenance, 0115, 0086)
heartbeat(tbl, drop_cols) as (values ('deletion_worker', array['last_run_at', 'last_counts'])),
retention(tbl, col, keep) as (values
  ('push_events', 'at', interval '1 day'), ('push_token_challenges', 'created_at', interval '1 day'),
  ('push_challenge_ledger', 'created_at', interval '2 days'), ('push_outbox', 'created_at', interval '7 days'),
  ('notice_read_audit', 'read_at', interval '30 days'), ('push_devices', 'last_seen', interval '90 days'),
  ('notice_failures', 'at', interval '90 days')),
cls as (
  select r.tbl, r.j, (r.j ~ s.rx) as direct, (not r.j ~ s.rx and r.j ~ f.p) as transitive,
         md5(case when h.tbl is null then r.j else (r.j::jsonb - h.drop_cols)::text end) as rh
    from rows_ r cross join seed s cross join fxrx f left join heartbeat h on h.tbl = r.tbl)
select 'M' as kind, 'census_at' as tbl, null::bigint as direct_fixture, null::bigint as transitive_fixture,
       null::bigint as other_rows, null::text as other_hash, to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_or_keep
union all
select 'M', 'fixture_accounts', count(*), null, null, null, null from auth.users u, seed s where u.id::text ~ s.rx
union all
select 'T', t.relname::text, coalesce(c.d, 0), coalesce(c.t, 0), coalesce(c.o, 0), coalesce(c.h, '-'), null
  from pg_class t join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
  left join (select tbl, count(*) filter (where direct) d, count(*) filter (where transitive) t,
                    count(*) filter (where not direct and not transitive) o,
                    left(md5(string_agg(rh, '' order by rh) filter (where not direct and not transitive)), 16) h
               from cls group by tbl) c on c.tbl = t.relname
 where t.relkind in ('r', 'p')
union all
-- one line per real row of a retention table: a hash of the row (no content) and the time its retention counts from
select 'R', c.tbl, null, null, null, left(c.rh, 16), (c.j::jsonb ->> x.col) || '|' || x.keep::text
  from cls c join retention x on x.tbl = c.tbl
 where not c.direct and not c.transitive
order by 1, 2, 6, 7;
