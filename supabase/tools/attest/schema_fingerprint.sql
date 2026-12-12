-- Campaign IV (WS24): a READ-ONLY fingerprint of the public schema: functions (definition and grants), tables and views
-- (kind, grants, row security), columns (type, not-null, default), constraints, indexes, policies and triggers. No data,
-- no settings (those differ by environment). Runs inside a read-only transaction that creates nothing.
--   psql "$DB" -X -At -f supabase/tools/attest/schema_fingerprint.sql
-- Calibration: the same server version and the same objects give the same value. Before relying on it for a staging
-- database, run it there once at the known stage (0135, read-only) and compare with the local 0135 build: equal means
-- the method holds for that server; different means compare per part (the second query lists the parts).
begin transaction read only;
select 'schema ' || md5(concat_ws('#',
  (select string_agg(x, '|' order by x) from (select p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(array_to_string(p.proacl, ','), '') x
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) a),
  (select string_agg(x, '|' order by x) from (select c.relname::text || c.relkind::text || coalesce(array_to_string(c.relacl, ','), '') || c.relrowsecurity::text x
     from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')) a),
  (select string_agg(x, '|' order by x) from (select c.relname::text || '.' || a.attname::text || format_type(a.atttypid, a.atttypmod) || a.attnotnull::text || coalesce(pg_get_expr(d.adbin, d.adrelid), '') x
     from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and a.attnum > 0 and not a.attisdropped) a),
  (select string_agg(x, '|' order by x) from (select conrelid::regclass::text || conname::text || pg_get_constraintdef(oid) x from pg_constraint where connamespace = 'public'::regnamespace) a),
  (select string_agg(x, '|' order by x) from (select pg_get_indexdef(i.indexrelid) x from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace) a),
  (select string_agg(x, '|' order by x) from (select tablename::text || policyname::text || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text x from pg_policies where schemaname = 'public') a),
  (select string_agg(x, '|' order by x) from (select tgrelid::regclass::text || tgname::text || tgenabled::text || tgfoid::regproc::text x from pg_trigger t join pg_class c on c.oid = t.tgrelid
     where not t.tgisinternal and c.relnamespace = 'public'::regnamespace) a)));
select 'part functions ' || md5(string_agg(x, '|' order by x)) from (select p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(array_to_string(p.proacl, ','), '') x
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) a
union all select 'part policies ' || md5(string_agg(x, '|' order by x)) from (select tablename::text || policyname::text || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text x from pg_policies where schemaname = 'public') a
union all select 'part function_count ' || count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
rollback;
