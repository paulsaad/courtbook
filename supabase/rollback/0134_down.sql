-- Reverse of 0134: close_club (0007) and expire_stale_holds (0014) as they were, byte for byte from the catalogue of a
-- database at 0133, and expire_stale_holds' EXECUTE grants as they were (authenticated, service_role).
CREATE OR REPLACE FUNCTION public.close_club(p_club uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_staff_of(p_club) then raise exception 'forbidden'; end if;
  if p_start >= p_end then raise exception 'bad_range'; end if;
  insert into blocks (club_id, court_id, start_at, end_at, reason, created_by)
  select p_club, id, p_start, p_end, coalesce(p_reason, 'closed'), auth.uid()
  from courts where club_id = p_club and active;
  get diagnostics n = row_count;
  return n;
exception
  when exclusion_violation then
    if sqlerrm = 'block_overlaps_booking' then
      raise exception 'block_overlaps_booking';   -- staff must cancel/move those bookings first
    end if;
    raise exception 'overlaps_existing_block';
end $function$;

-- expire_stale_holds as before (0014), and its grants
CREATE OR REPLACE FUNCTION public.expire_stale_holds(p_court uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
begin
  perform 1 from bookings where court_id = p_court and status = 'pending' and hold_expires_at < now() for update;
  update bookings set status = 'expired'
  where court_id = p_court and status = 'pending' and hold_expires_at < now();
  update payments p set status = 'expired'
  from bookings b
  where p.booking_id = b.id and b.court_id = p_court and b.status = 'expired' and p.status = 'pending';
end $function$;
grant execute on function public.expire_stale_holds(uuid) to authenticated, service_role;
