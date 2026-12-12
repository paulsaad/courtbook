-- Final review of the protected clean-ups (12 Dec, review of #440): what a clean-up would REMOVE or MODIFY, computed
-- from the database's own foreign keys (never a hand-kept list), and every such row that is not provably the test's.
-- Shared by staging_web_accept.mjs and staging_deployed_accept.mjs; run inside their clean-up transaction, after the
-- locks and the re-selection, before any deletion.
--   seeds    {"<table>": ["<primary key as row text>", ...], ...}  the rows the clean-up deletes explicitly
--   accounts the test accounts; clubs the test clubs
-- Returns '' when every removed or modified row is the test's own, else one line per table: what and how many.
-- 1. closure: every row the database would DELETE by ON DELETE CASCADE from the seeds, to a fixed point;
-- 2. modified: every row that is NOT removed but references a removed row through ON DELETE SET NULL / SET DEFAULT;
-- 3. ownership: a removed or modified row is the test's own when every account or club it names (any foreign key to
--    profiles, auth.users or clubs) is a test account or club. Anything else is collateral and refuses the clean-up.
-- NO ACTION / RESTRICT references are not followed: such a row makes the deletion itself fail (all or nothing).
create or replace function pg_temp.cleanup_collateral(seeds jsonb, accounts uuid[], clubs uuid[]) returns text
language plpgsql as $f$
declare t text; k text; f record; n bigint; added bigint; out text := ''; owner_cond text; pk text; pass int := 0;
begin
  create temp table if not exists cc_rows (tbl regclass, key text, how text, primary key (tbl, key)) on commit drop;
  truncate cc_rows;
  for t in select jsonb_object_keys(seeds) loop
    insert into cc_rows select t::regclass, v, 'deleted' from jsonb_array_elements_text(seeds -> t) v on conflict do nothing;
  end loop;
  -- 1. the cascade closure (each pass: children of rows already in the set)
  loop
    pass := pass + 1; added := 0;
    for f in select c.conrelid::regclass child, c.confrelid::regclass parent, c.conkey, c.confkey
               from pg_constraint c where c.contype = 'f' and c.confdeltype = 'c'
                and c.confrelid in (select distinct tbl from cc_rows) loop
      pk := pg_temp.cc_pk(f.child);
      execute format('insert into cc_rows select %L::regclass, %s, ''cascade'' from %s x where (%s) in (select %s from %s p where %s in (select key from cc_rows where tbl = %L::regclass)) on conflict do nothing',
                     f.child, pk, f.child, pg_temp.cc_cols(f.child, f.conkey, 'x'), pg_temp.cc_cols(f.parent, f.confkey, 'p'),
                     f.parent, pg_temp.cc_pk(f.parent, 'p'), f.parent);
      get diagnostics n = row_count; added := added + n;
    end loop;
    exit when added = 0 or pass > 20;
  end loop;
  if pass > 20 then return 'the cascade closure did not converge (more than 20 levels)'; end if;
  -- 2. rows kept but changed by SET NULL / SET DEFAULT
  for f in select c.conrelid::regclass child, c.confrelid::regclass parent, c.conkey, c.confkey
             from pg_constraint c where c.contype = 'f' and c.confdeltype in ('n', 'd')
              and c.confrelid in (select distinct tbl from cc_rows) loop
    execute format('insert into cc_rows select %L::regclass, %s, ''modified'' from %s x where (%s) in (select %s from %s p where %s in (select key from cc_rows where tbl = %L::regclass)) and %s not in (select key from cc_rows where tbl = %L::regclass) on conflict do nothing',
                   f.child, pg_temp.cc_pk(f.child), f.child, pg_temp.cc_cols(f.child, f.conkey, 'x'), pg_temp.cc_cols(f.parent, f.confkey, 'p'),
                   f.parent, pg_temp.cc_pk(f.parent, 'p'), f.parent, pg_temp.cc_pk(f.child), f.child);
  end loop;
  -- 3. ownership of every removed or modified row
  for t, k in select distinct tbl::text, how from cc_rows order by 1, 2 loop
    select string_agg(format('(x.%I is not null and x.%I <> all(%L::uuid[]))', a.attname, a.attname,
                             case when c.confrelid = 'clubs'::regclass then clubs else accounts end), ' or ')
      into owner_cond
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.conrelid = t::regclass and array_length(c.conkey, 1) = 1
       and c.confrelid in ('profiles'::regclass, 'auth.users'::regclass, 'clubs'::regclass)
       and a.atttypid = 'uuid'::regtype;
    -- the account and club rows themselves: their own id
    if t in ('profiles', 'auth.users') then owner_cond := concat_ws(' or ', owner_cond, format('x.id <> all(%L::uuid[])', accounts)); end if;
    if t = 'clubs' then owner_cond := concat_ws(' or ', owner_cond, format('x.id <> all(%L::uuid[])', clubs)); end if;
    continue when owner_cond is null;
    execute format('select count(*) from %s x where %s in (select key from cc_rows where tbl = %L::regclass and how = %L) and (%s)',
                   t, pg_temp.cc_pk(t::regclass), t, k, owner_cond) into n;
    if n > 0 then out := out || format('%s %s row(s) of %s name a real account or club; ', n, case k when 'modified' then 'MODIFIED' else 'REMOVED (' || k || ')' end, t); end if;
  end loop;
  return out;
end $f$;
-- the primary key of a table as row text (ctid when it has none: stable here, every parent is locked)
create or replace function pg_temp.cc_pk(t regclass, alias text default 'x') returns text language sql stable as $$
  select coalesce((select format('(%s)::text', c) from (
                       select string_agg(format('%I.%I', alias, a.attname), ', ' order by k.o) c
                         from pg_index i cross join unnest(i.indkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.n
                        where i.indrelid = t and i.indisprimary) z where c is not null), format('%I.ctid::text', alias)) $$;
create or replace function pg_temp.cc_cols(t regclass, cols smallint[], alias text) returns text language sql stable as $$
  select string_agg(format('%I.%I', alias, a.attname), ', ' order by k.o)
    from unnest(cols) with ordinality k(n, o) join pg_attribute a on a.attrelid = t and a.attnum = k.n $$;
