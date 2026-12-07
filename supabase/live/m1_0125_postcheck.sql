-- 0125 (M1 expand) postcheck: READ ONLY. Every row must be OK.
select 'Q1 the 13 functions exist, each SECURITY DEFINER with search_path public',
  (select count(*)::text from pg_proc where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking') and prosecdef and 'search_path=public' = any(proconfig)),
  case when (select count(*) from pg_proc where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking') and prosecdef and 'search_path=public' = any(proconfig)) = 13 then 'OK' else 'STOP' end
union all
select 'Q2 executable by signed-in users only (not anon, not public)',
  (select count(*)::text from pg_proc p where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking')
     and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')),
  case when (select count(*) from pg_proc p where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking')
     and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) = 13 then 'OK' else 'STOP' end
union all
select 'Q3 nothing existing changed: the table policies and cancel_booking are the pre-M1 ones',
  coalesce((select string_agg(policyname, ', ') from pg_policies where tablename in ('bookings','payments') and cmd = 'SELECT'), 'none'),
  case when exists (select 1 from pg_policies where tablename = 'bookings' and policyname = 'bookings: read')
        and (select prosrc ~ 'is_staff_of' from pg_proc where proname = 'cancel_booking') then 'OK' else 'STOP' end
union all
select 'Q4 desk_occupancy returns when, never who',
  pg_get_function_result('desk_occupancy(uuid,timestamptz,timestamptz,uuid[])'::regprocedure),
  case when pg_get_function_result('desk_occupancy(uuid,timestamptz,timestamptz,uuid[])'::regprocedure) !~ '(guest|player|phone|price|fee)' then 'OK' else 'STOP' end;
