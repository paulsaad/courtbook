-- 0126 (M1 restrict) preflight, database half: READ ONLY. Every row must be OK. The website half (the website SERVING
-- TRAFFIC is the switched one) is .github/scripts/m1-served-website.mjs; the workflow runs both and applies nothing
-- unless both pass.
select 'P1 0125 is applied: every desk and player function exists',
  (select count(*)::text from pg_proc where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking')),
  case when (select count(*) from pg_proc where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking')) = 13 then 'OK' else 'STOP' end
union all
select 'P2 the policies to narrow are the expected pre-M1 ones (nothing unexpected is replaced)',
  coalesce((select string_agg(policyname || ': ' || qual, '; ') from pg_policies where tablename in ('bookings','payments') and cmd = 'SELECT'), 'none'),
  case when (select count(*) from pg_policies where tablename in ('bookings','payments') and cmd = 'SELECT') = 2
        and exists (select 1 from pg_policies where tablename = 'bookings' and policyname = 'bookings: read')
        and exists (select 1 from pg_policies where tablename = 'payments' and policyname = 'payments: read own or club staff') then 'OK' else 'STOP' end
union all
select 'P3 the guards 0126 makes SECURITY DEFINER are the expected invoker functions',
  (select string_agg(proname || '=' || prosecdef, ' ' order by proname) from pg_proc where proname in ('courts_keep_booked_active','reject_block_over_booking','reject_booking_over_block')),
  case when (select count(*) from pg_proc where proname in ('courts_keep_booked_active','reject_block_over_booking','reject_booking_over_block')) = 3 then 'OK' else 'STOP' end
union all
select 'P4 staff and admin accounts on this database (information)',
  (select count(distinct profile_id)::text from club_staff) || ' staff, ' || (select count(*)::text from profiles where 'admin' = any(roles)) || ' admin', 'OK';
