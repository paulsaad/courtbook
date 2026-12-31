-- Undo 0114 (staging only, and only while no platform-fault refund exists: those are financial records).
-- Restores 0109's settle_payment_on_cancel exactly, the reason list of 0105, and drops 0114's functions and table.
do $$ begin
  if exists (select 1 from fee_charges where reason = 'platform_fault')
     or exists (select 1 from platform_fault_cancellations) then
    raise exception 'refused: platform-fault cancellations exist (financial records); nothing changed';
  end if;
end $$;
drop function if exists admin_platform_fault(uuid, text);
drop function if exists admin_cancel_platform_fault(uuid, text);
drop function if exists my_booking_money(uuid);
drop table if exists platform_fault_cancellations;
drop function if exists platform_fault_cancellations_append_only();
alter table fee_charges drop constraint if exists fee_charges_reason_check;
alter table fee_charges add constraint fee_charges_reason_check
  check (reason in ('club_cancelled', 'not_confirmed', 'duplicate', 'wrong_amount', 'wrong_currency', 'unmatched', 'extra_charge'));
create or replace function settle_payment_on_cancel(p_booking uuid, p_cause text) returns boolean
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; p payments%rowtype; v_cutoff int; n int;
begin
  if p_cause is null or p_cause not in ('player', 'club', 'account_deleted') then raise exception 'bad_cause'; end if;
  select * into b from bookings where id = p_booking;
  select * into p from payments where booking_id = p_booking for update;
  if not found then return false; end if;               -- desk or $0-fee booking: no CourtBook money
  if b.status = 'pending' then
    update payments set status = 'expired' where id = p.id and status = 'pending';
    return false;                                       -- an open attempt that later succeeds is owed back (late)
  end if;
  if b.status <> 'confirmed' then return false; end if;

  if p.kind = 'fee_only' then
    if p_cause <> 'club' then return false; end if;     -- D1: the player's own cancellation keeps the fee, at any time
    perform 1 from payment_attempts where payment_id = p.id for update;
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
  if p_cause = 'club' or b.start_at - make_interval(hours => v_cutoff) > now() then
    update payments set status = 'refund_due',
      note = case p_cause when 'club' then 'club-caused cancellation'
                          when 'account_deleted' then 'cancelled before cutoff (account deleted)'
                          else 'cancelled before cutoff' end
    where id = p.id and status = 'paid';
    get diagnostics n = row_count;
    return n > 0;
  end if;
  return false;
end $$;
revoke all on function settle_payment_on_cancel(uuid, text) from public, anon, authenticated, service_role;
