-- 0127 (number provisional; assigned at integration): a club raising its cancellation cutoff never applies to a booking
-- already made (finding F1, docs/club/ARCHITECTURE.md §9). The rule applied is the more favourable of the cutoff
-- recorded at booking and the club's current one; a reduction helps while in force and is NOT retained after a later
-- raise (review §3, 7 Dec; test L4c).
-- Before: every refund decision read clubs.cancel_cutoff_hours at the moment of cancellation, so a club that raised its
-- cutoff after a player paid (online court payment, or credits) could turn "cancelled in time, refunded" into "too late,
-- kept", retroactively.
-- After: the cutoff in force when the booking was made is recorded on it, and every refund decision uses
--   least(recorded, club's current)   (least() ignores NULL: rows without a record use the club's value)
-- so a raised cutoff does not apply to existing bookings and a lowered one does, for as long as it stays lowered. Why least() and not the recorded value
-- alone: the website and every installed app show the club's CURRENT cutoff; with least() the decision is never worse for
-- the player than what any client shows, so no client change is required for correctness (clients may later show
-- least() too; my_booking and my_bookings_money already return it).
-- Unchanged: signatures, return columns, grants; the club-caused rule; a moved booking keeps its recorded cutoff.
-- Bookings made before 0127 (campaign §3): their original cutoff cannot be established (no history of club settings
-- exists), so none is invented. They get the club's value AT THE MOMENT 0127 IS APPLIED, marked
-- cancel_cutoff_source = 'migration' (not 'booking'). Effect: from that moment on they are protected from increases;
-- before it, nothing changes (least(x, current) is never stricter than today's rule, which reads the current value).

alter table bookings add column if not exists cancel_cutoff_hours int;
alter table bookings add column if not exists cancel_cutoff_source text;   -- 'booking' (recorded at creation) | 'migration'
alter table bookings drop constraint if exists bookings_cutoff_source_check;
alter table bookings add constraint bookings_cutoff_source_check check (cancel_cutoff_source is null or cancel_cutoff_source in ('booking', 'migration'));

-- every insert path (hold_slot, book_at_desk, staff_book, coach and admin paths) gets the club's cutoff of that moment
create or replace function bookings_record_cutoff() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cancel_cutoff_hours is null then
    select cancel_cutoff_hours into new.cancel_cutoff_hours from clubs where id = new.club_id;
  end if;
  new.cancel_cutoff_source := coalesce(new.cancel_cutoff_source, 'booking');
  return new;
end $$;
revoke all on function bookings_record_cutoff() from public, anon, authenticated;
drop trigger if exists bookings_record_cutoff on bookings;
create trigger bookings_record_cutoff before insert on bookings for each row execute function bookings_record_cutoff();

-- existing bookings: the club's value now, marked as such (see the header: no historical value is invented)
update bookings b set cancel_cutoff_hours = c.cancel_cutoff_hours, cancel_cutoff_source = 'migration'
  from clubs c where c.id = b.club_id and b.cancel_cutoff_hours is null;
alter table bookings drop constraint if exists bookings_cutoff_range;
alter table bookings add constraint bookings_cutoff_range check (cancel_cutoff_hours is null or cancel_cutoff_hours between 0 and 1000);

-- the five functions that decide or return the rule: the same bodies, the club value replaced by least(recorded, club)

CREATE OR REPLACE FUNCTION public.settle_payment_on_cancel(p_booking uuid, p_cause text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b bookings%rowtype; p payments%rowtype; v_cutoff int; n int;
begin
  -- 0114: 'platform' = MatchSlot failed to provide the booked service (admin_platform_fault): owed back, as 'club'
  if p_cause is null or p_cause not in ('player', 'club', 'account_deleted', 'platform') then raise exception 'bad_cause'; end if;
  select * into b from bookings where id = p_booking;
  select * into p from payments where booking_id = p_booking for update;
  if not found then return false; end if;               -- desk or $0-fee booking: no CourtBook money
  if b.status = 'pending' then
    update payments set status = 'expired' where id = p.id and status = 'pending';
    return false;                                       -- an open attempt that later succeeds is owed back (late)
  end if;
  -- 0114: a MatchSlot failure is owed back also on a booking already cancelled (never reopened; kept money only)
  if b.status <> 'confirmed' and not (p_cause = 'platform' and b.status = 'cancelled') then return false; end if;

  if p.kind = 'fee_only' then
    if p_cause not in ('club', 'platform') then return false; end if;   -- D1: the player's own cancellation keeps the fee
    perform 1 from payment_attempts where payment_id = p.id for update;
    if p_cause = 'platform' then
      -- 0114: MatchSlot's own failure; who decided is in platform_fault_cancellations (not the club's columns)
      update fee_charges set disposition = 'refund_due', reason = 'platform_fault', refund_due_at = now()
      where payment_id = p.id and disposition = 'kept';
      get diagnostics n = row_count;
      update payments set status = 'refund_due', note = 'MatchSlot fault' where id = p.id and status = 'paid';
      return n > 0;
    end if;
    -- 0109 (M3): who chose "the club is cancelling" (the signed-in staff member), and when
    update fee_charges set disposition = 'refund_due', reason = 'club_cancelled', refund_due_at = now(),
           club_cancel_by = auth.uid(), club_cancel_at = now()
    where payment_id = p.id and disposition = 'kept';
    get diagnostics n = row_count;
    update payments set status = 'refund_due', note = 'club-caused cancellation' where id = p.id and status = 'paid';
    return n > 0;
  end if;

  -- court and fee paid online (demo clubs, Model 1): unchanged — club-caused, or before the club's cutoff
  v_cutoff := least(b.cancel_cutoff_hours, (select cancel_cutoff_hours from clubs where id = b.club_id));   -- 0127
  if p_cause in ('club', 'platform') or b.start_at - make_interval(hours => v_cutoff) > now() then
    update payments set status = 'refund_due',
      note = case p_cause when 'club' then 'club-caused cancellation' when 'platform' then 'MatchSlot fault'
                          when 'account_deleted' then 'cancelled before cutoff (account deleted)'
                          else 'cancelled before cutoff' end
    where id = p.id and status = 'paid';
    get diagnostics n = row_count;
    return n > 0;
  end if;
  return false;
end $function$
;

CREATE OR REPLACE FUNCTION public.cancel_booking(p_booking uuid, p_club_caused boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  cutoff := least(b.cancel_cutoff_hours, (select cancel_cutoff_hours from clubs where id = b.club_id));   -- 0127
  refund := b.start_at - make_interval(hours => cutoff) > now();
  if b.credit_tx_id is not null and refund then
    insert into credit_transactions (profile_id, delta, kind, booking_id, created_by)
    values (b.player_id, +1, 'refund', b.id, auth.uid());
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.club_cancel_booking(p_booking uuid, p_club_caused boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_court uuid; v_club uuid;
  b bookings%rowtype;
  cutoff int;
  refund boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select court_id, club_id into v_court, v_club from bookings where id = p_booking;
  -- a booking that does not exist and one outside the caller's clubs answer the same (no existence disclosure, §9)
  if not found or not is_staff_of(v_club) then raise exception 'not_found'; end if;   -- before any lock
  perform m1_admin_support('club_cancel_booking', v_club, p_booking);
  -- the lock order of cancel_booking: court -> booking -> payment
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p_booking for update;
  perform 1 from payments where booking_id = p_booking for update;

  if b.status not in ('confirmed', 'pending') then raise exception 'not_confirmed'; end if;
  if not is_staff_of(b.club_id) then raise exception 'not_found'; end if;  -- re-checked under the lock
  if p_club_caused and b.player_id = auth.uid() then raise exception 'forbidden'; end if;

  perform settle_payment_on_cancel(p_booking, case when p_club_caused then 'club' else 'player' end);

  update bookings set status = 'cancelled', cancelled_at = now() where id = p_booking;

  cutoff := least(b.cancel_cutoff_hours, (select cancel_cutoff_hours from clubs where id = b.club_id));   -- 0127
  refund := p_club_caused or b.start_at - make_interval(hours => cutoff) > now();
  if b.credit_tx_id is not null and refund then
    insert into credit_transactions (profile_id, delta, kind, booking_id, created_by)
    values (b.player_id, +1, 'refund', b.id, auth.uid());
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.my_booking(p_booking uuid)
 RETURNS TABLE(id uuid, player_id uuid, club_id uuid, court_id uuid, status text, start_at timestamp with time zone, end_at timestamp with time zone, hold_expires_at timestamp with time zone, price_usd numeric, fee_usd numeric, club_name text, club_slug text, club_timezone text, club_cancel_cutoff_hours integer, club_location_url text, club_payment_mode text, club_lat numeric, club_lng numeric, court_name text, court_sport text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.player_id, b.club_id, b.court_id, b.status::text, b.start_at, b.end_at, b.hold_expires_at, b.price_usd, b.fee_usd,
           c.name, c.slug, c.timezone, least(b.cancel_cutoff_hours, c.cancel_cutoff_hours),   -- 0127
           c.location_url, c.payment_mode, c.lat, c.lng,
           ct.name, ct.sport::text
      from bookings b
      join clubs c on c.id = b.club_id
      left join courts ct on ct.id = b.court_id
     where b.id = p_booking and b.player_id = auth.uid();
end $function$
;

CREATE OR REPLACE FUNCTION public.my_bookings_money(p_ids uuid[])
 RETURNS TABLE(id uuid, player_id uuid, price_usd numeric, fee_usd numeric, cancel_cutoff_hours integer, payment_kind text, payment_status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_ids is null or cardinality(p_ids) > 200 then raise exception 'bad_input'; end if;
  return query
    select b.id, b.player_id, b.price_usd, b.fee_usd, least(b.cancel_cutoff_hours, c.cancel_cutoff_hours),   -- 0127
           p.kind, p.status::text
      from bookings b
      join clubs c on c.id = b.club_id
      left join payments p on p.booking_id = b.id
     where b.id = any(p_ids) and b.player_id = auth.uid();
end $function$
;
