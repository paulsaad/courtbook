-- 0124 (push infrastructure, read provenance) postcheck: READ ONLY. Every row must be OK.
select 'Q1 every 0124 table has row level security on and no right for players or visitors (forget is an RPC)',
  (select string_agg(c.relname || ':' || c.relrowsecurity::text, ', ' order by c.relname) from pg_class c
    where c.relname in ('push_devices','push_settings','push_accounts','push_events','push_outbox','notice_read_audit') and c.relnamespace = 'public'::regnamespace),
  case when (select count(*) from pg_class c where c.relname in ('push_devices','push_settings','push_accounts','push_events','push_outbox','notice_read_audit')
              and c.relnamespace = 'public'::regnamespace and c.relrowsecurity
              and not has_table_privilege('anon', c.oid, 'select,insert,update,delete') and not has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')) = 6
       then 'OK' else 'STOP' end
union all
select 'Q2 push_events: no primary key, no unique index, no foreign key (inserts never wait on each other or on row locks)',
  (select count(*)::text from pg_index i where i.indrelid = 'public.push_events'::regclass and i.indisunique) || ' unique, ' ||
  (select count(*)::text from pg_constraint where conrelid = 'public.push_events'::regclass and contype in ('p','u','f')) || ' constraints',
  case when not exists (select 1 from pg_index i where i.indrelid = 'public.push_events'::regclass and i.indisunique)
        and not exists (select 1 from pg_constraint where conrelid = 'public.push_events'::regclass and contype in ('p','u','f')) then 'OK' else 'STOP' end
union all
select 'Q3 the dirty-mark functions bound each lock wait (lock_timeout 100ms) and catch every error',
  (select string_agg(proname || ':' || array_to_string(proconfig, ' '), ', ' order by proname) from pg_proc where proname in ('push_mark_notices','push_mark_match','push_audit_reads','push_forget_closing')),
  case when (select count(*) from pg_proc where proname in ('push_mark_notices','push_mark_match','push_audit_reads','push_forget_closing')
              and proconfig @> array['lock_timeout=100ms'] and prosrc ~* 'exception when others then null') = 4 then 'OK' else 'STOP' end
union all
select 'Q4 push_sender can execute exactly the seven sender functions and has no table right',
  (select string_agg(p.oid::regprocedure::text, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('push_sender', p.oid, 'execute')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  case when (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('push_sender', p.oid, 'execute')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) = 7
        and (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('push_sender', p.oid, 'execute')
              and p.proname in ('push_prepare','claim_push_work','record_push_results','push_receipts_due','record_push_receipts','push_maintenance','push_health')) = 7
        and not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p')
              and has_table_privilege('push_sender', c.oid, 'select,insert,update,delete')) then 'OK' else 'STOP' end
union all
select 'Q5 visitors can call forget_push_device and nothing else new; register needs a session',
  'anon forget ' || has_function_privilege('anon', 'public.forget_push_device(uuid,text)', 'execute')::text
  || ', anon register ' || has_function_privilege('anon', 'public.register_push_device(uuid,text,text,text,boolean,text)', 'execute')::text,
  case when has_function_privilege('anon', 'public.forget_push_device(uuid,text)', 'execute')
        and not has_function_privilege('anon', 'public.register_push_device(uuid,text,text,text,boolean,text)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q6 the direct read_at update is gone; marking only through mark_notices_read_v(jsonb, text)',
  'authenticated update(read_at) ' || has_column_privilege('authenticated', 'public.notifications', 'read_at', 'update')::text
  || ', old signature ' || (to_regprocedure('public.mark_notices_read_v(jsonb)') is not null)::text,
  case when not has_column_privilege('authenticated', 'public.notifications', 'read_at', 'update')
        and to_regprocedure('public.mark_notices_read_v(jsonb)') is null and to_regprocedure('public.mark_notices_read_v(jsonb,text)') is not null then 'OK' else 'STOP' end
union all
select 'Q8 push_sender carries its own time limits (statement 10s, lock 1s): PostgREST applies them per request',
  coalesce((select array_to_string(setconfig, ', ') from pg_db_role_setting s join pg_roles r on r.oid = s.setrole where r.rolname = 'push_sender' and s.setdatabase = 0), 'none'),
  case when (select setconfig from pg_db_role_setting s join pg_roles r on r.oid = s.setrole where r.rolname = 'push_sender' and s.setdatabase = 0)
            @> array['statement_timeout=10s', 'lock_timeout=1s'] then 'OK' else 'STOP' end
union all
select 'Q7 read provenance: nothing older than 31 days (retention)',
  (select count(*)::text from notice_read_audit where read_at < now() - interval '31 days'),
  case when not exists (select 1 from notice_read_audit where read_at < now() - interval '31 days') then 'OK' else 'STOP' end;
