-- Which migration is this database at? READ ONLY (one SELECT), for production before the launch (Main, 29 Dec).
-- Paste into Supabase, project courtbook (live), SQL Editor, Run. Expected answers per stage: production_versions.txt.
-- Shows counts, setting-free structure digests and object names; no names, e-mails or phone numbers.
with f as (select p.oid::regprocedure::text n, md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')) h from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  c as (select table_name || '.' || column_name || ':' || data_type x from information_schema.columns where table_schema = 'public'),
  p as (select tablename || '/' || policyname || md5(coalesce(qual, '') || coalesce(with_check, '')) x from pg_policies where schemaname = 'public')
select 1 as line, 'functions' as item, count(*) || ' ' || md5(string_agg(n || h, '|' order by n collate "C")) as value from f
union all select 2, 'columns', count(*) || ' ' || md5(string_agg(x, '|' order by x collate "C")) from c
union all select 3, 'policies', count(*) || ' ' || md5(string_agg(x, '|' order by x collate "C")) from p
union all select 4, 'staging marker (must be none)', coalesce(to_regclass('staging_meta.applied')::text, 'none')
union all select 5, 'accounts / admins / real clubs / demo clubs', (select count(*) from auth.users) || ' / ' || (select count(*) from profiles where 'admin' = any(roles)) || ' / ' || (select count(*) from clubs where not is_demo) || ' / ' || (select count(*) from clubs where is_demo)
union all select 6, 'bookings / still to come', (select count(*) from bookings) || ' / ' || (select count(*) from bookings where status <> 'cancelled' and start_at > now())
union all select 7, 'server', current_setting('server_version')
union all select 8, 'each function', string_agg(left(h, 6) || ' ' || n, '; ' order by n collate "C") from f
order by line;
