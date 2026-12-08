-- Reverse of 0134: close_club as it was before (0007), byte for byte from the catalogue of a database at 0133.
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
