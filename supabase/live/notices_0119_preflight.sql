-- 0119 (notice delivery retry) preflight: READ ONLY. Every row must be OK (staging-db r070_preflight with migrations 0119;
-- apply runs it itself). Builds on 0115 as fixed in #258 4e91d161 (the lock-order fix).
select 'P1 0115 is applied with the lock-order fix (profile locks without waiting)',
  (select count(*)::text from pg_proc where proname = 'notify_booking_player' and prosrc like '%for key share nowait%') || ' function(s)',
  case when exists (select 1 from pg_proc where proname = 'notify_booking_player' and prosrc like '%for key share nowait%') then 'OK' else 'STOP' end
union all
select 'P2 no notice queue yet, or an empty one (re-run)',
  case when to_regclass('public.notice_outbox') is null then 'absent' else 'present' end,
  case when to_regclass('public.notice_outbox') is null then 'OK'
       when (xpath('/row/c/text()', query_to_xml('select count(*) as c from notice_outbox where status = ''pending''', false, true, '')))[1]::text = '0' then 'OK' else 'STOP' end
union all
select 'P3 the booking notice trigger is in place and enabled',
  coalesce((select tgenabled::text from pg_trigger where tgname = 'bookings_notice_player'), 'missing'),
  case when exists (select 1 from pg_trigger where tgname = 'bookings_notice_player' and tgenabled = 'O') then 'OK' else 'STOP' end
union all
select 'P4 unread_notice_count exists with its 0115 signature (no arguments, int)',
  coalesce((select pg_get_function_result(oid) from pg_proc where proname = 'unread_notice_count' and pronargs = 0), 'missing'),
  case when exists (select 1 from pg_proc where proname = 'unread_notice_count' and pronargs = 0 and prorettype = 'int4'::regtype) then 'OK' else 'STOP' end
union all
select 'P5 the admin notice column text_free exists (0116 uses it too)',
  (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'text_free'),
  case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'text_free') then 'OK' else 'STOP' end
union all
select 'P6 notices lost before 0119 (information: from 0115 lock conflicts, last 7 days)',
  (select count(*)::text from notice_failures where at > now() - interval '7 days'), 'OK';
