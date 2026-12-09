-- WS21 (9 Dec): object-by-object privilege inventory of the public schema, read only. Effective rights (PUBLIC and
-- inherited grants included: has_*_privilege), not just explicit grants. One row per object:
--   kind | name | rls (tables) | policies by command | anon | authenticated | service_role | push_sender | definer | search_path
-- Rights: s select, i insert, u update, d delete, x execute.
\pset footer off
with rel as (
  select c.oid, case c.relkind when 'r' then 'table' when 'p' then 'table' when 'v' then 'view' when 'm' then 'matview' end as kind,
         c.relname as name, c.relrowsecurity as rls,
         (select string_agg(distinct p.polcmd::text, '') from pg_policy p where p.polrelid = c.oid) as pol
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
), rr as (
  select kind, name, case when kind = 'table' then rls::text else '-' end as rls, coalesce(pol, '') as policies,
    (select string_agg(r || ':' || concat_ws('',
        case when has_table_privilege(r, oid, 'select') then 's' end, case when has_table_privilege(r, oid, 'insert') then 'i' end,
        case when has_table_privilege(r, oid, 'update') then 'u' end, case when has_table_privilege(r, oid, 'delete') then 'd' end), ' ')
     from unnest(array['anon', 'authenticated', 'service_role', 'push_sender']) r where exists (select 1 from pg_roles where rolname = r)) as rights,
    '-' as definer, '-' as search_path
  from rel
), fn as (
  select 'function' as kind, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name, '-' as rls, '' as policies,
    (select string_agg(r || ':' || case when has_function_privilege(r, p.oid, 'execute') then 'x' else '' end, ' ')
     from unnest(array['anon', 'authenticated', 'service_role', 'push_sender']) r where exists (select 1 from pg_roles where rolname = r)) as rights,
    p.prosecdef::text as definer, coalesce(array_to_string(p.proconfig, ','), '') as search_path
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
)
select kind, name, rls, policies, rights, definer, search_path from rr
union all select kind, name, rls, policies, rights, definer, search_path from fn
order by 1, 2;
