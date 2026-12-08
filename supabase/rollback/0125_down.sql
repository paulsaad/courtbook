-- Undo of 0125 (M1 expand). ONLY while the switched website (stage S) is NOT deployed on this environment and 0126 is
-- NOT applied: the switched staff calendar calls these functions. Refuses otherwise. Removes the 13 functions, and the
-- admin support audit (m1_admin_support and its table admin_support_access, which 0125 also creates: missing from this
-- undo until 7 Dec, §8 rehearsal); nothing else existed before 0125, so this restores the 0122 state exactly. The audit
-- is never discarded: the undo refuses while it holds a row (an admin used the desk functions, so the switched website
-- was in use: the undo does not apply then anyway).
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'bookings' and policyname = 'bookings: read') then
    raise exception 'refused: 0126 (M1 restrict) is applied; 0125 cannot be undone (forward only)';
  end if;
end $$;
drop function if exists my_booking(uuid), my_postable_bookings(), my_booking_payment(uuid), my_bookings_money(uuid[]),
  my_booking_by_token(uuid), desk_bookings(uuid, timestamptz, timestamptz, uuid),
  desk_cancelled_bookings(uuid, timestamptz, timestamptz), desk_occupancy(uuid, timestamptz, timestamptz, uuid[]),
  desk_booking(uuid), desk_walk_in_landed(uuid, timestamptz, timestamptz, text), desk_payment_states(uuid[]),
  admin_booking_summary(uuid), club_cancel_booking(uuid, boolean);
do $$ begin
  if to_regclass('public.admin_support_access') is not null and exists (select 1 from admin_support_access) then
    raise exception 'refused: admin_support_access holds % row(s) (admin access to club bookings was recorded); nothing was changed',
      (select count(*) from admin_support_access);
  end if;
end $$;
drop function if exists m1_admin_support(text, uuid, uuid);
drop table if exists admin_support_access;
