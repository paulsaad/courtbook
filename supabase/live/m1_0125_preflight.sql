-- 0125 (M1 expand) preflight: READ ONLY. Every row must be OK. Builds on 0122; adds functions only.
select 'P1 0122 is applied (the stage 0125 builds on)',
  coalesce((select string_agg(proname, ',') from pg_proc where proname = 'mark_notices_read_v'), 'missing'),
  case when exists (select 1 from pg_proc where proname = 'mark_notices_read_v') then 'OK' else 'STOP' end
union all
select 'P2 none of the 0125 functions exists yet (nothing to overwrite)',
  coalesce((select string_agg(proname, ',') from pg_proc where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking')), 'none'),
  case when not exists (select 1 from pg_proc where proname in ('my_booking','my_postable_bookings','my_booking_payment','my_bookings_money','my_booking_by_token','desk_bookings','desk_cancelled_bookings','desk_occupancy','desk_booking','desk_walk_in_landed','desk_payment_states','admin_booking_summary','club_cancel_booking')) then 'OK' else 'STOP' end
union all
select 'P3 the table policies are still the pre-M1 ones (0126 not applied)',
  coalesce((select string_agg(policyname, ', ') from pg_policies where tablename in ('bookings','payments') and cmd = 'SELECT'), 'none'),
  case when exists (select 1 from pg_policies where tablename = 'bookings' and policyname = 'bookings: read')
        and exists (select 1 from pg_policies where tablename = 'payments' and policyname = 'payments: read own or club staff') then 'OK' else 'STOP' end
union all
select 'P4 staff and admin accounts (information: who the desk functions serve)',
  (select count(distinct profile_id)::text from club_staff) || ' staff, ' || (select count(*)::text from profiles where 'admin' = any(roles)) || ' admin', 'OK';
