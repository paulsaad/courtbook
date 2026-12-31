-- 0114 (draft, M12 follow-up; independent review of #199, 3 Dec). Applied nowhere; real payments stay off.
-- Registry: docs/migrations/REGISTRY.md (0114 reserved for this). After 0110; independent of 0111–0113.
--
-- T. MatchSlot technical failure (Paul's fee decision, 3 Dec: "MatchSlot technical failure → refund"). Two different
--    things, kept apart:
--    - A LOST RESPONSE after a valid, confirmed booking is not a failure to provide the service: the booking stands,
--      the fee is kept, a retry charges nothing more (start_payment_attempt refuses a paid payment), and any second
--      charge that still happens is owed back as a duplicate or extra charge (0105/0109, unchanged).
--    - A GENUINE FAILURE TO PROVIDE THE BOOKED SERVICE because of MatchSlot (the club never had the booking, the court
--      was given twice because of our defect, …) is decided by an admin: admin_platform_fault. Who pressed Cancel does
--      not decide who was responsible (review of ed48ca8, point 2):
--        a confirmed booking is cancelled (also once its time has passed: the service was not provided);
--        a booking the player (or anyone) already cancelled stays cancelled — never reopened — and a fee it KEPT becomes
--        owed back. Money already owed back (club cancellation, an extra charge) is left as it is: never a second
--        obligation. Nothing to owe back is refused (nothing_to_refund) and records nothing.
--      The money follows settle_payment_on_cancel with the cause 'platform': the fee is owed back (platform_fault), on
--      a Model 1 demo club the court price too. ONE decision per booking (already_decided otherwise). Who decided,
--      when, why and in which state the booking was are recorded (platform_fault_cancellations, append-only through
--      ordinary access). The player is told in fixed words, without the admin's note.
-- V. A booking never hides money owed back, whatever its status (review: "a confirmed booking must not conceal a refund
--    obligation"; review of ed48ca8, points 1 and 4). my_booking_money(booking) gives the caller, for their OWN booking
--    only, ONE ROW PER CURRENCY: the amount kept, the amount owed back ('refund_due': an obligation, not a refund
--    started) and the amount refunded (completed with a provider reference). Amounts in different currencies are never
--    added together (a wrong-currency charge is recorded in its own currency). Nothing for anyone else's booking.
-- Lock order unchanged: court → booking → payment → payment_attempts → fee_charges.
-- Idempotent. Undo: supabase/rollback/0114_down.sql (refuses once a platform-fault refund exists).

-- ------------------------------------------------------------------ data
alter table fee_charges drop constraint if exists fee_charges_reason_check;
alter table fee_charges add constraint fee_charges_reason_check
  check (reason in ('club_cancelled', 'not_confirmed', 'duplicate', 'wrong_amount', 'wrong_currency', 'unmatched', 'extra_charge', 'platform_fault'));

create table if not exists platform_fault_cancellations (
  booking_id  uuid primary key,                -- no foreign key: the record outlives the booking's account
  admin_id    uuid not null,
  note        text not null check (length(btrim(note)) between 3 and 300),
  booking_was text not null check (booking_was in ('confirmed', 'cancelled')),   -- the booking's status when decided
  decided_at  timestamptz not null default now()
);
alter table platform_fault_cancellations enable row level security;
revoke all on platform_fault_cancellations from public, anon, authenticated, service_role;
create or replace function platform_fault_cancellations_append_only() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'platform_fault_cancellations is append-only'; end $$;
drop trigger if exists platform_fault_cancellations_append_only on platform_fault_cancellations;
create trigger platform_fault_cancellations_append_only before update or delete on platform_fault_cancellations
  for each row execute function platform_fault_cancellations_append_only();
drop trigger if exists platform_fault_cancellations_no_truncate on platform_fault_cancellations;
create trigger platform_fault_cancellations_no_truncate before truncate on platform_fault_cancellations
  for each statement execute function platform_fault_cancellations_append_only();

-- ------------------------------------------------------------------ the shared rule, with the cause 'platform'
create or replace function settle_payment_on_cancel(p_booking uuid, p_cause text) returns boolean
language plpgsql security definer set search_path = public as $$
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
  select cancel_cutoff_hours into v_cutoff from clubs where id = b.club_id;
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
end $$;
revoke all on function settle_payment_on_cancel(uuid, text) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------ T: an admin's decision
create or replace function admin_platform_fault(p_booking uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_court uuid; b bookings%rowtype; owed boolean; was text;
begin
  if auth.uid() is null or not is_admin() then raise exception 'forbidden'; end if;
  if p_note is null or length(btrim(p_note)) < 3 or length(btrim(p_note)) > 300 then raise exception 'note_required'; end if;
  select court_id into v_court from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p_booking for update;     -- serialises with a cancellation and a second decision
  perform 1 from payments where booking_id = p_booking for update;
  if exists (select 1 from platform_fault_cancellations where booking_id = p_booking) then raise exception 'already_decided'; end if;
  if b.status not in ('confirmed', 'cancelled') then raise exception 'not_eligible'; end if;
  was := b.status;
  owed := settle_payment_on_cancel(p_booking, 'platform');
  if was = 'confirmed' then
    update bookings set status = 'cancelled', cancelled_at = now() where id = p_booking;
  elsif not owed then
    raise exception 'nothing_to_refund';   -- already cancelled and nothing kept (already owed back, or never paid)
  end if;
  insert into platform_fault_cancellations (booking_id, admin_id, note, booking_was) values (p_booking, auth.uid(), btrim(p_note), was);
  perform notify(b.player_id, 'booking_cancelled_platform', null, case when was = 'confirmed'
    then 'Your booking was cancelled because of a problem on our side. Any MatchSlot fee you paid is due back to you.'
    else 'A problem on our side affected your booking. The MatchSlot fee you paid is due back to you.' end);
  return jsonb_build_object('cancelled_now', was = 'confirmed', 'refund_owed', owed);
end $$;
revoke all on function admin_platform_fault(uuid, text) from public, anon;
grant execute on function admin_platform_fault(uuid, text) to authenticated;   -- admins only (checked inside)

-- ------------------------------------------------------------------ V: the player's own money for one booking
drop function if exists my_booking_money(uuid);
create function my_booking_money(p_booking uuid)
returns table (currency text, kept numeric, owed_back numeric, refunded numeric)
language sql stable security definer set search_path = public as $$
  select c.currency,
         coalesce(sum(c.amount) filter (where c.disposition = 'kept'), 0),
         coalesce(sum(c.amount) filter (where c.disposition = 'refund_due'), 0),
         coalesce(sum(c.refund_amount) filter (where c.disposition = 'refunded'), 0)
  from bookings b
  join payments p on p.booking_id = b.id
  join fee_charges c on c.payment_id = p.id
  where b.id = p_booking and auth.uid() is not null and b.player_id = auth.uid()
  group by c.currency
  order by c.currency;
$$;
revoke all on function my_booking_money(uuid) from public, anon;
grant execute on function my_booking_money(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_proc where proname = 'refuse_writes_by_closed_account') then
    execute 'drop trigger if exists closed_account_lockout on platform_fault_cancellations';
    execute 'create trigger closed_account_lockout before insert or update or delete on platform_fault_cancellations '
         || 'for each statement execute function refuse_writes_by_closed_account()';
  end if;
end $$;
