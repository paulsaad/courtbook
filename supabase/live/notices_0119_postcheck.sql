-- 0119 (notice delivery retry) postcheck: READ ONLY. Every row must be OK (staging-db r070_postcheck with migrations 0119;
-- apply runs it itself right after the commit).
select 'Q1 the queue exists, with row level security and no client access',
  'rls ' || coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.notice_outbox')), 'missing')
    || ', authenticated select ' || coalesce(has_table_privilege('authenticated', 'public.notice_outbox', 'select')::text, '-')
    || ', anon select ' || coalesce(has_table_privilege('anon', 'public.notice_outbox', 'select')::text, '-'),
  case when (select relrowsecurity from pg_class where oid = to_regclass('public.notice_outbox'))
        and not has_table_privilege('authenticated', 'public.notice_outbox', 'select,insert,update,delete')
        and not has_table_privilege('anon', 'public.notice_outbox', 'select,insert,update,delete') then 'OK' else 'STOP' end
union all
select 'Q2 the trigger queues instead of skipping (and keeps the lock-order fix)',
  (select count(*)::text from pg_proc where proname = 'notify_booking_player' and prosrc like '%insert into notice_outbox%' and prosrc like '%for key share nowait%'),
  case when exists (select 1 from pg_proc where proname = 'notify_booking_player' and prosrc like '%insert into notice_outbox%' and prosrc like '%for key share nowait%') then 'OK' else 'STOP' end
union all
select 'Q3 the retry runs for the service role only',
  'service ' || has_function_privilege('service_role', 'public.deliver_pending_notices(int, uuid)', 'execute')::text
    || ', authenticated ' || has_function_privilege('authenticated', 'public.deliver_pending_notices(int, uuid)', 'execute')::text
    || ', anon ' || has_function_privilege('anon', 'public.deliver_pending_notices(int, uuid)', 'execute')::text,
  case when has_function_privilege('service_role', 'public.deliver_pending_notices(int, uuid)', 'execute')
        and not has_function_privilege('authenticated', 'public.deliver_pending_notices(int, uuid)', 'execute')
        and not has_function_privilege('anon', 'public.deliver_pending_notices(int, uuid)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q4 the internal steps are not callable by any client',
  'try ' || has_function_privilege('authenticated', 'public.notice_outbox_try(notice_outbox)', 'execute')::text
    || ', put ' || has_function_privilege('authenticated', 'public.put_booking_notice(uuid, text, uuid, uuid, text)', 'execute')::text
    || ', text ' || has_function_privilege('authenticated', 'public.booking_notice_text(text, uuid, timestamptz)', 'execute')::text,
  case when not has_function_privilege('authenticated', 'public.notice_outbox_try(notice_outbox)', 'execute')
        and not has_function_privilege('authenticated', 'public.put_booking_notice(uuid, text, uuid, uuid, text)', 'execute')
        and not has_function_privilege('authenticated', 'public.booking_notice_text(text, uuid, timestamptz)', 'execute')
        and not has_function_privilege('anon', 'public.put_booking_notice(uuid, text, uuid, uuid, text)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q5 unread_notice_count: same signature, signed-in players only, may deliver (volatile)',
  (select provolatile::text from pg_proc where proname = 'unread_notice_count' and pronargs = 0)
    || ', authenticated ' || has_function_privilege('authenticated', 'public.unread_notice_count()', 'execute')::text
    || ', anon ' || has_function_privilege('anon', 'public.unread_notice_count()', 'execute')::text,
  case when (select provolatile from pg_proc where proname = 'unread_notice_count' and pronargs = 0 and prorettype = 'int4'::regtype) = 'v'
        and has_function_privilege('authenticated', 'public.unread_notice_count()', 'execute')
        and not has_function_privilege('anon', 'public.unread_notice_count()', 'execute') then 'OK' else 'STOP' end
union all
select 'Q6 the booking notice and platform-fault triggers are enabled',
  coalesce((select string_agg(tgname || '=' || tgenabled::text, ', ' order by tgname) from pg_trigger where tgname in ('bookings_notice_player', 'platform_fault_notice_only')), 'missing'),
  case when (select count(*) from pg_trigger where tgname in ('bookings_notice_player', 'platform_fault_notice_only') and tgenabled = 'O') = 2 then 'OK' else 'STOP' end
union all
select 'Q7 the platform-fault rule also supersedes a queued generic notice',
  (select count(*)::text from pg_proc where proname = 'platform_fault_notice_only' and prosrc like '%update notice_outbox%'),
  case when exists (select 1 from pg_proc where proname = 'platform_fault_notice_only' and prosrc like '%update notice_outbox%') then 'OK' else 'STOP' end
union all
select 'Q8 queued notices right now (information)',
  (select count(*)::text from notice_outbox where status = 'pending'), 'OK';
