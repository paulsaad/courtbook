-- 0115 (booking notices): READ-ONLY preflight. Every row must end in OK; any STOP: do not apply, report it.
--   bash .github/scripts/run-check.sh "$DB" supabase/live/notices_0115_preflight.sql status
select 'P1 0114 is applied (platform-fault cancellations exist)',
  coalesce(to_regclass('public.platform_fault_cancellations')::text, 'missing'),
  case when to_regclass('public.platform_fault_cancellations') is not null then 'OK' else 'STOP' end
union all
select 'P2 the game sync trigger is attached and sorts after the new trigger (bookings_notice_player < bookings_sync_matches)',
  coalesce((select tgname from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_sync_matches'), 'missing'),
  case when exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_sync_matches')
        and 'bookings_notice_player' < 'bookings_sync_matches' then 'OK' else 'STOP' end
union all
select 'P3 notifications: own-read policy only, no client insert',
  'authenticated insert ' || has_table_privilege('authenticated', 'public.notifications', 'insert')::text,
  case when not has_table_privilege('authenticated', 'public.notifications', 'insert')
        and not has_table_privilege('anon', 'public.notifications', 'insert') then 'OK' else 'STOP' end
union all
select 'P4 notifications is small enough for the column add (metadata only; reported for information)',
  (select count(*)::text from notifications) || ' rows',
  case when (select count(*) from notifications) < 1000000 then 'OK' else 'STOP' end
union all
select 'P5 nothing named like 0115 exists yet, or exactly 0115''s (a re-run)',
  coalesce((select string_agg(proname, ',') from pg_proc where pronamespace = 'public'::regnamespace
             and proname in ('notify_booking_player', 'mark_notices_read_for', 'unread_notice_count')), 'none'),
  'OK';
