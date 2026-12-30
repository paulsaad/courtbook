-- MatchSlot: at which stage is PRODUCTION? For Paul: Supabase -> the LIVE project (its address contains lgujfbwunokobjxlvpuf)
-- -> SQL Editor -> paste all -> Run -> Download CSV (or send a picture of the first columns).
-- READ ONLY: one SELECT. It shows names of tables and functions and counts; no player's name, e-mail, phone or message.
with inventory as (select x from (
  select 'function ' || p.oid::regprocedure::text || ' ' || left(md5(regexp_replace(p.prosrc, '\s+', ' ', 'g') || p.prosecdef::text || coalesce(array_to_string(p.proconfig, ','), '')), 12) x from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  union all select 'column ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and a.attnum > 0 and not a.attisdropped
  union all select 'policy ' || tablename || ' / ' || policyname || ' ' || cmd || ' ' || permissive || ' ' || array_to_string(roles, ',') from pg_policies where schemaname = 'public'
  union all select 'rls ' || relname || ' ' || relrowsecurity::text from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
  union all select 'constraint ' || conrelid::regclass::text || ' ' || conname || ' ' || contype::text from pg_constraint where connamespace = 'public'::regnamespace and conrelid <> 0 and contype <> 'n'
  union all select 'trigger ' || tgrelid::regclass::text || ' ' || tgname || ' ' || tgfoid::regproc::text || ' ' || tgenabled::text from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
  union all select 'index ' || c.relname from pg_index i join pg_class c on c.oid = i.indexrelid where c.relnamespace = 'public'::regnamespace
  union all select 'client may run ' || p.oid::regprocedure::text || ' ' || concat_ws(',', case when has_function_privilege('anon', p.oid, 'execute') then 'anon' end, case when has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated' end) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
  union all select 'client table right ' || c.relname || ' ' || r || ' ' || pr from pg_class c, unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) pr where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r, c.oid, pr)
) s)
select case md5(string_agg(x, E'\n' order by x collate "C") || E'\n')
         when 'd53de20e5d23fe43bcab3359b44fef4b' then 'exactly 0077'
         when '9931320ade50a150fc0d096cfc5695e1' then 'exactly 0093'
         when '415fd89a5c59f5faaf8e4d1bb1a5c360' then 'exactly 0104'
         else 'none of the known stages: send the CSV' end as production_is_at,
       count(*) as objects,
       coalesce(to_regclass('staging_meta.applied')::text, 'none') as staging_marker_must_be_none,
       current_setting('server_version') as server,
       (select count(*) from auth.users) as accounts,
       (select count(*) from clubs where not is_demo) as real_clubs,
       (select count(*) from bookings where status <> 'cancelled' and start_at > now()) as upcoming_bookings,
       string_agg(x, E'\n' order by x collate "C") as everything
from inventory;
