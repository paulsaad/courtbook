-- 0126 M1 RESTRICT (PR #292 §8.1, stage R). Applied only after:
--   * 0125 (E) is applied on this environment, and
--   * the website SERVING TRAFFIC there is the switched one (S): the workflow's preflight fetches its /api/health/m1
--     and requires {"m1":"switched"} from a commit that contains the switch (.github/scripts/m1-served-website.mjs).
-- Forward only: there is no undo that widens access again (supabase/rollback/0126_forward_fix.md).
--
--   L2  cancel_booking: the player's OWN booking only. Another's booking -> not_found for everyone (staff and admins
--       included); p_club_caused -> forbidden. The club's desk cancels through club_cancel_booking (0125).
--   L3  bookings / payments read policies: the owner only, admins included. The desk and the admin tools read through
--       the 0125 functions.
--   G   three trigger guards that read `bookings` ran with the CALLER's row visibility. With L3 a staff member would
--       see only their own bookings there, so e.g. a court booked by a player could be deactivated from the club
--       settings (a direct `courts` update). They become SECURITY DEFINER, so they always see every booking of the
--       court, exactly what staff saw before L3.

-- ------------------------------------------------------------------------------------------------------------ G
alter function courts_keep_booked_active() security definer;
alter function courts_keep_booked_active() set search_path = public;
alter function reject_block_over_booking() security definer;
alter function reject_block_over_booking() set search_path = public;
alter function reject_booking_over_block() security definer;
alter function reject_booking_over_block() set search_path = public;

-- ------------------------------------------------------------------------------------------------------------ L2
create or replace function cancel_booking(p_booking uuid, p_club_caused boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_court uuid; v_player uuid;
  b bookings%rowtype;
  cutoff int;
  refund boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_club_caused then raise exception 'forbidden'; end if;   -- the club's choice: club_cancel_booking only

  -- ownership BEFORE any lock: another's booking is refused without touching (or revealing) it
  select court_id, player_id into v_court, v_player from bookings where id = p_booking;
  if not found or v_player is distinct from auth.uid() then raise exception 'not_found'; end if;

  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p_booking for update;
  perform 1 from payments where booking_id = p_booking for update;
  if b.player_id is distinct from auth.uid() then raise exception 'not_found'; end if;   -- re-checked under the lock

  if b.status not in ('confirmed', 'pending') then raise exception 'not_confirmed'; end if;
  -- 0083: a player cancels only before the start; a hold can still be released
  if b.status = 'confirmed' and b.start_at <= now() then raise exception 'booking_started'; end if;

  perform settle_payment_on_cancel(p_booking, 'player');

  update bookings set status = 'cancelled', cancelled_at = now() where id = p_booking;

  select cancel_cutoff_hours into cutoff from clubs where id = b.club_id;
  refund := b.start_at - make_interval(hours => cutoff) > now();
  if b.credit_tx_id is not null and refund then
    insert into credit_transactions (profile_id, delta, kind, booking_id, created_by)
    values (b.player_id, +1, 'refund', b.id, auth.uid());
  end if;
end $$;
revoke all on function cancel_booking(uuid, boolean) from public, anon;
grant execute on function cancel_booking(uuid, boolean) to authenticated;

-- ------------------------------------------------------------------------------------------------------------ L3
drop policy if exists "bookings: read" on bookings;
drop policy if exists "bookings: read own" on bookings;   -- re-applying is a no-op
create policy "bookings: read own" on bookings for select using (player_id = auth.uid());

drop policy if exists "payments: read own or club staff" on payments;
drop policy if exists "payments: read own" on payments;
create policy "payments: read own" on payments for select using (profile_id = auth.uid());
