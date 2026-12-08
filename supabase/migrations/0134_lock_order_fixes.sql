-- 0134 (9 Dec, Main, WS6): two lock-order fixes found by the seeded booking stress. (1) close_club takes its courts in
-- the documented order. (2) expire_stale_holds takes the court before the holds, and is no longer callable by clients.
--
-- (1) close_club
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
-- Reverse: supabase/rollback/0134_down.sql (both definitions and the grants as before).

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

-- (2) expire_stale_holds (0013/0014): locked the court's expired holds without the court, in no particular row order.
-- Every caller inside the database already holds the court (the two blocks/bookings triggers, hold_slot_core,
-- book_at_desk_core, staff_book), so for them nothing changes. But it was EXECUTE-able by authenticated and service_role:
-- a direct call took booking rows before the court and, at 50,000 operations (seed 2026, 16 workers), formed cycles
-- with walk-ins (staff_book_req) and payment starts: 40P01. It now locks the court first and the holds in id order, and
-- only the database itself calls it (EXECUTE revoked from public, anon, authenticated, service_role). Nothing in the
-- website or the app calls it (expiry is lazy: any reservation, walk-in or block on the court ends stale holds first).
create or replace function public.expire_stale_holds(p_court uuid)
returns void
language plpgsql
as $function$
begin
  -- 0134: the court first (the documented order: court → booking), then the holds in a fixed order
  perform 1 from courts where id = p_court for update;
  perform 1 from bookings where court_id = p_court and status = 'pending' and hold_expires_at < now() order by id for update;
  update bookings set status = 'expired'
  where court_id = p_court and status = 'pending' and hold_expires_at < now();
  update payments p set status = 'expired'
  from bookings b
  where p.booking_id = b.id and b.court_id = p_court and b.status = 'expired' and p.status = 'pending';
end $function$;
revoke execute on function public.expire_stale_holds(uuid) from public, anon, authenticated, service_role;
