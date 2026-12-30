-- MatchSlot: what exactly is PRODUCTION? (version 2, 30 Dec: compares the definitions, not only the names)
-- Supabase -> the LIVE project (its address contains lgujfbwunokobjxlvpuf) -> SQL Editor -> new query -> paste ALL -> Run
-- -> Export -> Download CSV. READ ONLY: it changes nothing. It shows rules and names; no player's name, e-mail or message.
set local search_path = public, extensions;
with ns as (select oid, nspname from pg_namespace where nspname in ('public', 'private')),
-- roles belong to the whole server: push_sender counts only where this database gave it something
pusher as (select oid from pg_roles where rolname = 'push_sender' and exists (select 1 from pg_shdepend d where d.refobjid = pg_roles.oid and d.dbid = (select oid from pg_database where datname = current_database()))),
clients as (select oid, rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role') or oid in (select oid from pusher)),
rel as (select c.*, n.nspname from pg_class c join ns n on n.oid = c.relnamespace where not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')),
fn as (select p.*, n.nspname from pg_proc p join ns n on n.oid = p.pronamespace where not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')),
inventory as (select regexp_replace(x, '[\n\r]+ *', ' ', 'g') as x from (
  select 'function ' || nspname || ' ' || oid::regprocedure::text || ' ' || case when prokind in ('a', 'w') then prokind::text || ' ' || prosrc
         else left(encode(sha256(convert_to(regexp_replace(pg_get_functiondef(oid), '[ \t\r]+(\n|$)', '\1', 'g'), 'UTF8')), 'hex'), 32) || case when prosecdef then ' definer' else '' end end x from fn
  union all select 'function right ' || f.nspname || ' ' || f.oid::regprocedure::text || ' ' || string_agg(r.rolname, ',' order by r.rolname) from fn f join clients r on has_function_privilege(r.oid, f.oid, 'execute') group by f.nspname, f.oid
  union all select 'table ' || nspname || ' ' || relname || ' ' || relkind::text || relpersistence::text || ' rls=' || relrowsecurity || ' forced=' || relforcerowsecurity || ' identity=' || relreplident::text || ' ' || coalesce(array_to_string(reloptions, ','), '') from rel where relkind in ('r', 'p', 'v', 'm', 'f')
  union all select 'table storage ' || relname || ' rls=' || relrowsecurity from pg_class where relnamespace = to_regnamespace('storage') and relname in ('objects', 'buckets') and relkind = 'r'
  union all select 'view ' || nspname || ' ' || relname || ' ' || left(encode(sha256(convert_to(pg_get_viewdef(oid), 'UTF8')), 'hex'), 32) from rel where relkind in ('v', 'm')
  union all select 'rule ' || c.nspname || ' ' || c.relname || ' ' || r.ev_enabled::text || ' ' || pg_get_ruledef(r.oid) from pg_rewrite r join rel c on c.oid = r.ev_class where r.rulename <> '_RETURN'
  union all select 'column ' || c.nspname || ' ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end
         || case when a.attidentity <> '' then ' identity ' || a.attidentity::text else '' end || case when a.attgenerated <> '' then ' generated' else '' end
         || case when a.attcollation <> 0 and a.attcollation <> t.typcollation then ' collate ' || a.attcollation::regcollation::text else '' end
         || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
    from pg_attribute a join rel c on c.oid = a.attrelid join pg_type t on t.oid = a.atttypid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relkind in ('r', 'p', 'v', 'm', 'f', 'c') and a.attnum > 0 and not a.attisdropped
  union all select 'policy ' || schemaname || ' ' || tablename || ' / ' || policyname || ' ' || cmd || ' ' || permissive || ' to ' || (select string_agg(r::text, ',' order by r::text) from unnest(roles) r)
         || ' using (' || coalesce(qual, '-') || ') check (' || coalesce(with_check, '-') || ')' from pg_policies where schemaname in ('public', 'private', 'storage', 'realtime')
  union all select 'constraint ' || n.nspname || ' ' || coalesce(nullif(c.conrelid, 0)::regclass::text, c.contypid::regtype::text) || ' ' || c.conname || ' ' || pg_get_constraintdef(c.oid) from pg_constraint c join ns n on n.oid = c.connamespace where c.contype <> 'n'
  union all select 'index ' || c.nspname || ' ' || pg_get_indexdef(i.indexrelid) || case when i.indisvalid and i.indisready then '' else ' NOT VALID' end from pg_index i join rel c on c.oid = i.indexrelid
  union all select 'trigger ' || n.nspname || ' ' || c.relname || ' ' || t.tgenabled::text || ' ' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid
    where not t.tgisinternal and (n.nspname in ('public', 'private') or p.pronamespace in (select oid from ns) or (n.nspname in ('auth', 'storage') and p.pronamespace <> n.oid))
  union all select 'event trigger ' || e.evtname || ' ' || e.evtevent || ' ' || e.evtenabled::text || ' ' || e.evtfoid::regprocedure::text from pg_event_trigger e join fn on fn.oid = e.evtfoid
  union all select 'type ' || n.nspname || ' ' || t.typname || ' enum ' || (select string_agg(quote_literal(enumlabel), ',' order by enumsortorder) from pg_enum where enumtypid = t.oid) from pg_type t join ns n on n.oid = t.typnamespace where t.typtype = 'e'
  union all select 'type ' || n.nspname || ' ' || t.typname || ' domain ' || format_type(t.typbasetype, t.typtypmod) || case when t.typnotnull then ' not null' else '' end || coalesce(' default ' || t.typdefault, '') from pg_type t join ns n on n.oid = t.typnamespace where t.typtype = 'd'
  union all select 'sequence ' || c.nspname || ' ' || c.relname || ' ' || s.seqtypid::regtype::text || ' ' || concat_ws(',', s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcache, s.seqcycle) from pg_sequence s join rel c on c.oid = s.seqrelid
  union all select 'table right ' || c.nspname || ' ' || c.relname || ' ' || r.rolname || ' ' || string_agg(p, ',' order by p) from rel c cross join clients r cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
    where c.relkind in ('r', 'p', 'v', 'm', 'f') and has_table_privilege(r.oid, c.oid, p) group by c.nspname, c.relname, r.rolname
  union all select 'column right ' || c.nspname || ' ' || c.relname || '.' || a.attname || ' ' || r.rolname || ' ' || string_agg(p, ',' order by p) from rel c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped cross join clients r cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p
    where a.attacl is not null and c.relkind in ('r', 'p', 'v', 'm', 'f') and has_column_privilege(r.oid, c.oid, a.attnum, p) and not has_table_privilege(r.oid, c.oid, p) group by c.nspname, c.relname, a.attname, r.rolname
  union all select 'sequence right ' || c.nspname || ' ' || c.relname || ' ' || r.rolname || ' ' || string_agg(p, ',' order by p) from (select * from rel where relkind = 'S') c cross join clients r cross join unnest(array['USAGE', 'SELECT', 'UPDATE']) p where has_sequence_privilege(r.oid, c.oid, p) group by c.nspname, c.relname, r.rolname
  union all select 'schema right ' || n.nspname || ' ' || r.rolname || ' ' || p from ns n cross join clients r cross join unnest(array['USAGE', 'CREATE']) p where has_schema_privilege(r.oid, n.oid, p)
  union all select distinct 'right of another role ' || g.what || ' ' || coalesce(r.rolname, '?') || ' ' || a.privilege_type from (
      select relacl acl, 'table ' || relname what from rel union all select proacl, 'function ' || oid::regprocedure::text from fn union all select nspacl, 'schema ' || nspname from pg_namespace where oid in (select oid from ns)) g cross join lateral aclexplode(g.acl) a left join pg_roles r on r.oid = a.grantee
    where a.grantee <> 0 and (r.rolname is null or (r.rolname not in ('postgres', 'anon', 'authenticated', 'service_role', 'push_sender', 'pg_database_owner', 'dashboard_user') and r.rolname not like 'supabase\_%'))
  union all select distinct 'right with grant option ' || c.relname || ' ' || coalesce(r.rolname, 'public') || ' ' || a.privilege_type from rel c cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee where a.is_grantable and (a.grantee = 0 or r.rolname in ('anon', 'authenticated', 'service_role', 'push_sender'))
  union all select 'default right ' || coalesce(d.defaclnamespace::regnamespace::text, 'everywhere') || ' ' || d.defaclobjtype::text || ' ' || coalesce(r.rolname, case when a.grantee = 0 then 'public' end) || ' ' || string_agg(a.privilege_type, ',' order by a.privilege_type)
    from (select oid, nullif(defaclnamespace, 0) defaclnamespace, defaclobjtype, defaclacl from pg_default_acl where defaclrole = (select oid from pg_roles where rolname = 'postgres')) d cross join lateral aclexplode(d.defaclacl) a left join clients r on r.oid = a.grantee
    where (d.defaclnamespace is null or d.defaclnamespace in (select oid from ns)) and (a.grantee = 0 or r.oid is not null) and a.privilege_type <> 'MAINTAIN' group by d.defaclnamespace, d.defaclobjtype, r.rolname, a.grantee
  union all select 'owner ' || o.what || ' ' || r.rolname from (select relowner own, 'table ' || relname what from rel where relkind in ('r', 'p', 'v', 'm', 'f') union all select proowner, 'function ' || oid::regprocedure::text from fn) o join pg_roles r on r.oid = o.own where r.rolname <> 'postgres'
  union all select 'role ' || rolname || ' super=' || rolsuper || ' bypassrls=' || rolbypassrls || ' login=' || rolcanlogin || ' createrole=' || rolcreaterole || ' createdb=' || rolcreatedb from pg_roles where rolname in ('anon', 'authenticated') or oid in (select oid from pusher)
  union all select 'role setting push_sender ' || s from pg_roles, unnest(rolconfig) s where oid in (select oid from pusher)
  union all select 'role member ' || m.rolname || ' of ' || g.rolname from pg_auth_members a join pg_roles m on m.oid = a.member join pg_roles g on g.oid = a.roleid where m.rolname in ('anon', 'authenticated') or m.oid in (select oid from pusher) or (g.oid in (select oid from pusher) and m.rolname not in ('postgres', 'supabase_admin'))
  union all select 'request gate ' || s from pg_db_role_setting d cross join unnest(d.setconfig) s where d.setrole = (select oid from pg_roles where rolname = 'authenticator') and d.setdatabase in (0, (select oid from pg_database where datname = current_database())) and s like 'pgrst.db_pre_request%'
  union all select 'live channel ' || p.pubname || ' insert=' || p.pubinsert || ' update=' || p.pubupdate || ' delete=' || p.pubdelete || ' truncate=' || p.pubtruncate || ' all tables=' || p.puballtables from pg_publication p where p.pubname = 'supabase_realtime' or p.puballtables
  union all select 'live channel ' || p.pubname || ' sends ' || t.schemaname || '.' || t.tablename || ' (' || array_to_string(t.attnames, ',') || ') where ' || coalesce(t.rowfilter, '-') from pg_publication p join pg_publication_tables t using (pubname) where t.schemaname in ('public', 'private', 'auth', 'storage')
  union all select 'schema ' || nspname from pg_namespace where nspname !~ '^(pg_|_)' and nspname not in ('information_schema', 'public', 'auth', 'storage', 'realtime', 'extensions', 'graphql', 'graphql_public', 'vault', 'pgbouncer', 'net', 'cron', 'supabase_functions', 'supabase_migrations', 'pgsodium', 'pgsodium_masks', 'release_meta')
  union all select 'bucket ' || v from unnest(xpath('//v/text()', query_to_xml('select id || '' public='' || coalesce(public::text, ''-'') || '' limit='' || coalesce(file_size_limit::text, ''-'') || '' types='' || coalesce(array_to_string(allowed_mime_types, '',''), ''-'') as v from storage.buckets', false, false, '')) ) q(v0), lateral (select v0::text v) z
  union all select 'scheduled job ' || v0::text from unnest(xpath('//v/text()', query_to_xml(case when to_regclass('cron.job') is null then 'select 1 as n where false' else 'select jobname || '' '' || schedule || '' active='' || active || '' '' || command as v from cron.job' end, false, false, ''))) q(v0)
) s)
select case md5(string_agg(x, E'\n' order by x collate "C") || E'\n')
         when '28aa0460ea90886f54473b42f961766d' then 'exactly 0077'
         when '76248dfe6c423bb9c3372c12ebf20be3' then 'exactly 0077, with the two recorded rights differences'
         when 'b2ddad554fb7afb40f4d0273ca6c5ad4' then 'exactly 0093'
         else 'different: send the CSV' end as production_is,
       count(*) as objects,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and position(E'\r' in prosrc) > 0) as functions_with_windows_line_ends,
       (select case md5(string_agg(p.oid::regprocedure::text || ' ' || md5(replace(p.prosrc, E'\r\n', E'\n')), E'\n' order by p.oid::regprocedure::text collate "C")) when 'a44176dbaf0d70e7e24c7a2e0dd45d8c' then 'yes' else 'NO' end
          from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')) as code_is_0077_byte_for_byte,
       coalesce(to_regclass('staging_meta.applied')::text, 'none') as staging_marker_must_be_none,
       current_setting('server_version') as server,
       string_agg(x, E'\n' order by x collate "C") as everything
from inventory;
