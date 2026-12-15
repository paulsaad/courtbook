-- Staging device fixtures: which rows are fixtures, and proof that nothing else is touched. (Main, 8 Dec.)
-- Defines session-only helpers in pg_temp (nothing is created in the database). Run inside the load or remove
-- transaction, after guard.sql. No fixture or personal data is printed: only table names, column names and counts.
--
-- fixture rows (fx_row): the seeds are the fixture accounts (auth.users ids de00000?-…-0000000000d?) and the fixture
--   clubs (de0000c?-…-0000000000c?). A row is a fixture row if it references a fixture row, through a foreign key
--   (any table in public, every column of the key) or through a uuid column without a foreign key whose value is the id
--   of a fixture row (notice_outbox.profile_id, booking_confirmations.booking_id, push_events.*, …). Repeated until
--   nothing is added.
-- cross-boundary: a fixture row that ALSO references a row that is not a fixture (a real player's booking on a fixture
--   court, a real player's favourite of a fixture club, a fixture account's booking on a real court, a real admin's
--   action on a fixture booking, a block between a real and a fixture account, …). Any such row stops everything: the
--   fixtures cannot be removed or replaced without touching real data. Only the shared catalogues listed in fx_shared
--   (towns, sports, areas, credit packs) may be referenced by both. A new table that references them is caught too.
--   push_events is not a record but a dirty mark ("recompute this account or game"; append only, no foreign key, the
--   sender re-derives everything from the source tables and is off on staging): a mark that names a fixture account or
--   game is a fixture row and is deleted with the fixtures, even if it also names a real account. It is never a link.
-- snapshot: every row of every public table that is not a fixture row, as a multiset of row hashes, taken under a
--   SHARE ROW EXCLUSIVE lock on every public table (writers wait, readers do not; 10 s lock timeout). The load and the
--   remove each compare the snapshot before and after: one changed, added or deleted real row fails the transaction.
\set ON_ERROR_STOP 1

create temp table fx_shared (tbl regclass primary key) on commit drop;
insert into fx_shared values ('public.towns'), ('public.sports'), ('public.districts'), ('public.governorates'), ('public.credit_packs');

create or replace function pg_temp.fx_key(tbl regclass, a text) returns text language sql stable as $$
  select case when exists (select 1 from pg_attribute where attrelid = tbl and attname = 'id' and not attisdropped)
              then a || '.id::text' else a || '.ctid::text' end
$$;

-- every public table, plus auth.users as the parent of profiles
create or replace function pg_temp.fx_tables() returns setof regclass language sql stable as $$
  select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
  union all select 'auth.users'::regclass
$$;

-- foreign keys between those tables, with the join condition child c → parent p (every column of the key)
create or replace function pg_temp.fx_edges() returns table (child regclass, parent regclass, cols text, cond text)
language sql stable as $$
  select k.conrelid::regclass, k.confrelid::regclass,
         string_agg(quote_ident(ca.attname), ',' order by u.ord),
         string_agg(format('c.%I = p.%I', ca.attname, pa.attname), ' and ' order by u.ord)
    from pg_constraint k
    cross join lateral unnest(k.conkey, k.confkey) with ordinality as u(ck, pk, ord)
    join pg_attribute ca on ca.attrelid = k.conrelid and ca.attnum = u.ck
    join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = u.pk
   where k.contype = 'f' and k.conrelid in (select pg_temp.fx_tables()) and k.confrelid in (select pg_temp.fx_tables())
   group by k.oid, k.conrelid, k.confrelid
$$;

-- uuid columns that are not the row's id and not part of a foreign key: references kept by value
create or replace function pg_temp.fx_loose() returns table (tbl regclass, col name) language sql stable as $$
  select a.attrelid::regclass, a.attname from pg_attribute a
   where a.attrelid in (select pg_temp.fx_tables()) and a.attrelid <> 'auth.users'::regclass
     and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype and a.attname <> 'id'
     and not exists (select 1 from pg_constraint k where k.contype = 'f' and k.conrelid = a.attrelid and a.attnum = any (k.conkey))
$$;

create or replace function pg_temp.fx_build() returns int language plpgsql as $$
declare e record; added bigint; n bigint; total bigint := 0; rounds int := 0;
begin
  create temp table if not exists fx_row (tbl regclass, key text, primary key (tbl, key)) on commit drop;
  create temp table if not exists fx_ids (key text primary key) on commit drop;   -- uuid ids of fixture rows
  truncate fx_row; truncate fx_ids;
  -- seeds: the five accounts and two clubs that exist (fixture-ids.sql); their ids are fixture ids even once deleted,
  -- so a value naming a deleted fixture account (a column without a foreign key) is still found
  insert into fx_row select 'auth.users'::regclass, u.id::text from auth.users u where u.id in (select id from pg_temp.fx_accounts());
  insert into fx_row select 'public.clubs'::regclass, c.id::text from clubs c where c.id in (select pg_temp.fx_club_ids());
  insert into fx_ids select id::text from pg_temp.fx_accounts() union select x::text from pg_temp.fx_club_ids() x on conflict do nothing;
  loop
    rounds := rounds + 1; added := 0;
    insert into fx_ids select r.key from fx_row r join pg_attribute a on a.attrelid = r.tbl and a.attname = 'id' and a.atttypid = 'uuid'::regtype
      on conflict do nothing;
    for e in select * from pg_temp.fx_edges() loop
      execute format('insert into fx_row select %L::regclass, %s from %s c join %s p on %s where %s in (select key from fx_row where tbl = %L::regclass) on conflict do nothing',
                     e.child, pg_temp.fx_key(e.child, 'c'), e.child, e.parent, e.cond, pg_temp.fx_key(e.parent, 'p'), e.parent);
      get diagnostics n = row_count; added := added + n;
    end loop;
    for e in select * from pg_temp.fx_loose() loop
      execute format('insert into fx_row select %L::regclass, %s from %s c where c.%I::text in (select key from fx_ids) on conflict do nothing',
                     e.tbl, pg_temp.fx_key(e.tbl, 'c'), e.tbl, e.col);
      get diagnostics n = row_count; added := added + n;
    end loop;
    total := total + added;
    exit when added = 0;
    if rounds > 50 then raise exception 'refusing: the fixture closure did not settle'; end if;
  end loop;
  return (select count(*) from fx_row);
end $$;

-- cross-boundary rows: "table.columns: n" for every fixture row that also references a non-fixture row
create or replace function pg_temp.fx_cross() returns setof text language plpgsql as $$
declare e record; n bigint;
begin
  create temp table if not exists fx_real_ids (key text primary key) on commit drop;   -- uuid ids of real rows
  truncate fx_real_ids;
  for e in select t from pg_temp.fx_tables() t
            where exists (select 1 from pg_attribute where attrelid = t and attname = 'id' and atttypid = 'uuid'::regtype) loop
    execute format('insert into fx_real_ids select c.id::text from %s c where c.id::text not in (select key from fx_row where tbl = %L::regclass) on conflict do nothing', e.t, e.t);
  end loop;
  for e in select * from pg_temp.fx_edges() where parent not in (select tbl from fx_shared) loop
    execute format('select count(*) from %s c join %s p on %s where %s in (select key from fx_row where tbl = %L::regclass) and %s not in (select key from fx_row where tbl = %L::regclass)',
                   e.child, e.parent, e.cond, pg_temp.fx_key(e.child, 'c'), e.child, pg_temp.fx_key(e.parent, 'p'), e.parent) into n;
    if n > 0 then return next format('%s(%s) -> %s: %s', e.child, e.cols, e.parent, n); end if;
  end loop;
  for e in select * from pg_temp.fx_loose() where tbl <> 'public.push_events'::regclass loop
    execute format('select count(*) from %s c where %s in (select key from fx_row where tbl = %L::regclass) and c.%I::text in (select key from fx_real_ids)',
                   e.tbl, pg_temp.fx_key(e.tbl, 'c'), e.tbl, e.col) into n;
    if n > 0 then return next format('%s.%s (by value): %s', e.tbl, e.col, n); end if;
  end loop;
end $$;

create or replace function pg_temp.fx_refuse_cross(stage text) returns void language plpgsql as $$
declare x text; msg text := '';
begin
  for x in select pg_temp.fx_cross() loop msg := msg || '; ' || x; end loop;
  if msg <> '' then
    raise exception 'refusing (%): fixture rows are linked to real rows, nothing was changed%', stage, msg;
  end if;
end $$;

create or replace function pg_temp.fx_lock() returns void language plpgsql as $$
declare t regclass;
begin
  perform set_config('lock_timeout', '10s', true);
  for t in select x from pg_temp.fx_tables() x where x <> 'auth.users'::regclass order by x::oid loop
    execute format('lock table %s in share row exclusive mode', t);
  end loop;
end $$;

-- multiset of row hashes of every non-fixture row of every public table (auth.users is Supabase Auth's: not compared)
create or replace function pg_temp.fx_snap(p_label text) returns void language plpgsql as $$
declare t regclass;
begin
  create temp table if not exists fx_snap (label text, tbl regclass, h text, n bigint) on commit drop;
  delete from fx_snap s where s.label = p_label;
  for t in select x from pg_temp.fx_tables() x where x <> 'auth.users'::regclass loop
    execute format('insert into fx_snap select %L, %L::regclass, md5(c::text), count(*) from %s c where %s not in (select key from fx_row where tbl = %L::regclass) group by 3',
                   p_label, t, t, pg_temp.fx_key(t, 'c'), t);
  end loop;
end $$;

create or replace function pg_temp.fx_same(a text, b text) returns void language plpgsql as $$
declare d text;
begin
  select string_agg(distinct tbl::text, ', ') into d from (
    select coalesce(x.tbl, y.tbl) tbl from (select * from fx_snap where label = a) x
      full join (select * from fx_snap where label = b) y on x.tbl = y.tbl and x.h = y.h
     where x.n is distinct from y.n) z;
  if d is not null then raise exception 'refusing: real rows changed in % (rolled back)', d; end if;
end $$;

-- delete the fixture rows of one table (only rows listed in fx_row); returns rows deleted
create or replace function pg_temp.fx_delete(t regclass) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute format('delete from %s c where %s in (select key from fx_row where tbl = %L::regclass)', t, pg_temp.fx_key(t, 'c'), t);
  get diagnostics n = row_count; return n;
end $$;
