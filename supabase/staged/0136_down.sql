-- Rollback of 0136: legacy_booking_allowed() reads app_settings again (0133). The setting was deleted by 0136 and is
-- NOT restored: the doors stay closed until a reviewed step sets 'legacy_booking' = 'allowed' on purpose.
create or replace function legacy_booking_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'legacy_booking'), '') = 'allowed'
$$;
revoke all on function legacy_booking_allowed() from public, anon, authenticated;
