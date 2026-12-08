-- 0134 (9 Dec, Main, WS6): close_club takes its courts in the documented order.
--
-- Found by the seeded booking stress (supabase/tests/stress/booking_stress.mjs, seed 7, 1,000 operations, 8 workers):
--   40P01 deadlock detected — close_club  ×  reserve_quoted  ×  move_booking_priced (three sessions).
-- close_club inserts one block per active court in one statement; the blocks trigger (reject_block_over_booking) locks
-- each court FOR UPDATE as the insert reaches it, i.e. in whatever order the scan returns the courts. Every other path
-- that holds more than one court takes them sorted (lock_courts, 0014's documented order: courts sorted by id), so a
-- staff move between two of the club's courts and a reservation on a third closed a cycle with it.
--
-- The fix: lock every active court of the club through lock_courts (sorted) BEFORE the insert. The trigger then asks
-- for rows this transaction already holds and never waits. Nothing else changes: same rights, same rules, same answers
-- (block_overlaps_booking, overlaps_existing_block), same count returned.
-- Reverse: supabase/rollback/0134_down.sql (the definition before, from 0007).

create or replace function public.close_club(p_club uuid, p_start timestamptz, p_end timestamptz, p_reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  n int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_staff_of(p_club) then raise exception 'forbidden'; end if;
  if p_start >= p_end then raise exception 'bad_range'; end if;
  -- 0134: every court of the club first, sorted (lock_courts), as every multi-court path does
  perform lock_courts(coalesce((select array_agg(id) from courts where club_id = p_club and active), '{}'));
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
