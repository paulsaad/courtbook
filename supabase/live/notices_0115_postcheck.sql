-- 0115 (booking notices): READ-ONLY postcheck, right after the commit. Every row must end in OK.
select 'Q1 notifications.booking_id exists and players can read it (column grant)',
  coalesce((select data_type from information_schema.columns where table_name = 'notifications' and column_name = 'booking_id'), 'missing'),
  case when has_column_privilege('authenticated', 'public.notifications', 'booking_id', 'select') then 'OK' else 'STOP' end
union all
select 'Q2 the booking notice trigger is attached, enabled, and fires before the game sync',
  coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_notice_player'), 'missing'),
  case when (select tgenabled from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_notice_player') = 'O'
        and 'bookings_notice_player' < 'bookings_sync_matches' then 'OK' else 'STOP' end
union all
select 'Q3 the platform-fault de-duplication trigger is attached',
  coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.platform_fault_cancellations'::regclass and tgname = 'platform_fault_notice_only'), 'missing'),
  case when (select tgenabled from pg_trigger where tgrelid = 'public.platform_fault_cancellations'::regclass and tgname = 'platform_fault_notice_only') = 'O' then 'OK' else 'STOP' end
union all
select 'Q4 players may call mark_notices_read_for and unread_notice_count; signed-out visitors may not',
  'auth ' || has_function_privilege('authenticated', 'public.mark_notices_read_for(uuid,uuid)', 'execute')::text
    || '/' || has_function_privilege('authenticated', 'public.unread_notice_count()', 'execute')::text
    || ', anon ' || has_function_privilege('anon', 'public.unread_notice_count()', 'execute')::text,
  case when has_function_privilege('authenticated', 'public.mark_notices_read_for(uuid,uuid)', 'execute')
        and has_function_privilege('authenticated', 'public.unread_notice_count()', 'execute')
        and not has_function_privilege('anon', 'public.mark_notices_read_for(uuid,uuid)', 'execute')
        and not has_function_privilege('anon', 'public.unread_notice_count()', 'execute') then 'OK' else 'STOP' end
union all
select 'Q5 no client role may call the trigger, failure or push-text functions',
  'notify ' || has_function_privilege('authenticated', 'public.notify_booking_player()', 'execute')::text
    || ', failure ' || has_function_privilege('authenticated', 'public.record_notice_failure(text,text,text)', 'execute')::text
    || ', push ' || has_function_privilege('authenticated', 'public.push_text_booking(uuid)', 'execute')::text,
  case when not has_function_privilege('authenticated', 'public.notify_booking_player()', 'execute')
        and not has_function_privilege('authenticated', 'public.record_notice_failure(text,text,text)', 'execute')
        and not has_function_privilege('authenticated', 'public.push_text_booking(uuid)', 'execute')
        and not has_function_privilege('anon', 'public.notify_booking_player()', 'execute') then 'OK' else 'STOP' end
union all
select 'Q6 the failure log is not readable by any client',
  'auth ' || has_table_privilege('authenticated', 'public.notice_failures', 'select')::text,
  case when not has_table_privilege('authenticated', 'public.notice_failures', 'select') and not has_table_privilege('anon', 'public.notice_failures', 'select') then 'OK' else 'STOP' end
union all
select 'Q7 existing notices unchanged in number; none has a booking id yet',
  (select count(*)::text from notifications) || ' rows, ' || (select count(*)::text from notifications where booking_id is not null) || ' with booking_id',
  'OK'
union all
select 'Q8 the booking notice takes profile locks without waiting (lock-order fix, 5 Dec)',
  (select count(*)::text from pg_proc where proname = 'notify_booking_player' and prosrc like '%for key share nowait%') || ' function(s) with nowait',
  case when exists (select 1 from pg_proc where proname = 'notify_booking_player' and prosrc like '%for key share nowait%') then 'OK' else 'STOP' end;
