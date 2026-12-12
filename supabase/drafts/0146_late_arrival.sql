-- 0146 (DRAFT, 10 Dec night) — late arrival registration (Paul's decision of 10 Dec; development only, NOT activated).
-- Never in supabase/migrations; local scratch databases only until Paul approves 0.9.0.
--
-- Paul: "Late arrival registration is allowed within the same Beirut calendar day, with the actual registration time
-- and responsible staff recorded. It must not silently change financial records."
--
-- register_late_arrival(booking, request): the desk records that the players came, at any time of the booking's own
-- club-local day (before, during or after the booking; also when it was marked a no-show earlier that day).
-- * The time recorded is the moment of registration (clock_timestamp()), never a time typed by the desk; the staff
--   member is the caller. Lateness is computed, never entered: minutes after the booking's start.
-- * A no-show of the same day is reversed IN THE SAME TRANSACTION (status back to confirmed), and recorded as such.
-- * Money: every figure of booking_money (price, due, paid, refunded, waived, adjusted, outstanding, refund due, paid
--   online, owes) is read before and after. If any differs, the whole registration is refused ('money_would_change')
--   and nothing is kept. Under today's rules (RM6/RM7) a no-show and a played booking owe the same: nothing changes. If
--   Paul ever decides that a no-show owes something different, this refuses instead of moving money silently; the
--   desk then uses the money screens, where every change is an explicit, audited entry.
-- * The ledger is never written by this function.
-- * Every registration leaves an audit row (booking_desk_events): who, when, the lateness, whether a no-show was
--   reversed, and the money as it was (identical before and after, by construction).
-- * Idempotent: the same request again answers the first registration; a booking already arrived answers its arrival.

create table if not exists booking_desk_events (
  id          bigint generated always as identity primary key,
  booking_id  uuid not null references bookings(id) on delete cascade,
  club_id     uuid not null references clubs(id),
  kind        text not null check (kind in ('late_arrival', 'arrival_after_no_show', 'cancelled_after_arrival')),
  at          timestamptz not null default clock_timestamp(),
  by_profile  uuid not null,
  late_minutes int not null check (late_minutes >= 0),
  money       jsonb not null,                    -- booking_money's figures, identical before and after
  request_id  uuid not null unique,
  -- Paul's E3 (12 Dec): the reason of an exceptional cancellation after check-in (a code; never free text)
  reason      text check (reason is null or reason in ('court_unusable', 'weather', 'injury_or_emergency', 'club_closed_unexpectedly', 'checked_in_in_error')),
  check ((kind = 'cancelled_after_arrival') = (reason is not null))
);
alter table booking_desk_events enable row level security;              -- no policy: definer functions only
revoke all on booking_desk_events from public, anon, authenticated;

-- booking_money_figures: defined once in 0141 (11 Dec, WS15)

create or replace function register_late_arrival(p_booking uuid, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_court uuid; b bookings%rowtype; tz text; before jsonb; after jsonb; prev booking_desk_events%rowtype; was_ns boolean; late int; t timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  select court_id into v_court from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;   -- court, then booking
  select * into b from bookings where id = p_booking for update;
  perform require_club_rank(b.club_id, 1);
  select * into prev from booking_desk_events where request_id = p_request;
  if found then
    if prev.booking_id <> p_booking then raise exception 'request_conflict'; end if;
    return jsonb_build_object('arrived_at', b.arrived_at, 'late_minutes', prev.late_minutes,
                              'was_no_show', prev.kind = 'arrival_after_no_show', 'replayed', true);
  end if;
  select timezone into tz from clubs where id = b.club_id;
  if (b.start_at at time zone tz)::date <> (now() at time zone tz)::date then raise exception 'not_today'; end if;
  if b.status not in ('confirmed', 'no_show') then raise exception 'not_confirmed'; end if;
  if b.arrived_at is not null then
    return jsonb_build_object('arrived_at', b.arrived_at, 'late_minutes', greatest(0, floor(extract(epoch from (b.arrived_at - b.start_at)) / 60))::int,
                              'was_no_show', false, 'replayed', true);
  end if;
  before := booking_money_figures(p_booking);
  was_ns := b.status = 'no_show';
  t := clock_timestamp();
  late := greatest(0, floor(extract(epoch from (t - b.start_at)) / 60))::int;
  -- WS11 (11 Dec, campaign III): a no-show freed the court; if it was booked since, say so (court_rebooked / coach_rebooked)
  -- instead of the raw exclusion error. The court lock above makes the check exact; the constraint stays the guarantee.
  if was_ns then perform assert_no_rebooking(p_booking); end if;
  update bookings set status = 'confirmed', no_show_at = null, no_show_by = null, arrived_at = t, arrived_by = auth.uid()
   where id = p_booking;
  after := booking_money_figures(p_booking);
  if after is distinct from before then
    raise exception 'money_would_change' using detail = 'before ' || before::text || ' after ' || after::text;
  end if;
  insert into booking_desk_events (booking_id, club_id, kind, at, by_profile, late_minutes, money, request_id)
  values (p_booking, b.club_id, case when was_ns then 'arrival_after_no_show' else 'late_arrival' end, t, auth.uid(), late, before, p_request);
  return jsonb_build_object('arrived_at', t, 'late_minutes', late, 'was_no_show', was_ns, 'replayed', false);
end $$;
revoke all on function register_late_arrival(uuid, uuid) from public, anon, authenticated;
grant execute on function register_late_arrival(uuid, uuid) to authenticated;

-- Paul's E3 (12 Dec): a booking whose customer has CHECKED IN is cancelled by nobody's ordinary path: not the player
-- (cancel_booking, before the start), not the desk (club_cancel_booking). One exception path: a manager or the owner,
-- with a reason code (club_cancel_after_arrival below). An account closure is its own authority and stays allowed.
-- A trigger, so every path that cancels (now or later) is covered, not only the ones written today.
create or replace function bookings_arrived_cancel_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.arrived_at is not null and new.status = 'cancelled' and old.status is distinct from 'cancelled'
     and coalesce(new.cancelled_cause, '') <> 'account_deleted'
     and current_setting('club090.cancel_after_arrival', true) is distinct from 'on' then
    raise exception 'arrived_cancel_needs_reason';
  end if;
  return new;
end $$;
revoke all on function bookings_arrived_cancel_guard() from public, anon, authenticated;
drop trigger if exists bookings_arrived_cancel_guard on bookings;
create trigger bookings_arrived_cancel_guard before update of status on bookings for each row execute function bookings_arrived_cancel_guard();

-- The exceptional cancellation: manager or owner; a reason code; the club's cause, so the customer owes nothing and
-- anything paid is owed back (refunds stay the owner's, E2: owner_money_entry); a credit used is returned; an online
-- payment is settled as for any club cancellation. Recorded in booking_desk_events with who, when, the reason and the
-- money as it was before. The same request again answers the first. Lock order: court → booking → payment, as
-- club_cancel_booking.
create or replace function cancel_after_arrival_reason_codes() returns text[] language sql immutable as $$
  select array['court_unusable', 'weather', 'injury_or_emergency', 'club_closed_unexpectedly', 'checked_in_in_error'] $$;
revoke all on function cancel_after_arrival_reason_codes() from public, anon, authenticated;
create or replace function club_cancel_after_arrival(p_booking uuid, p_reason text, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_court uuid; v_club uuid; b bookings%rowtype; before jsonb; prev booking_desk_events%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  select court_id, club_id into v_court, v_club from bookings where id = p_booking;
  if not found or not club_member_rank_at_least(v_club, 1) then raise exception 'not_found'; end if;
  -- review of #441 (12 Dec): locks first (court → booking → payments), then the caller's CURRENT role, and only then
  -- the replay check. A replay never answers someone who is not, at this moment, a manager or the owner of the club
  -- (a receptionist, a manager whose role was lowered or removed); and two identical requests serialize on the
  -- booking lock, so the second sees the first's committed event and replays it.
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p_booking for update;
  perform 1 from payments where booking_id = p_booking for update;
  if not club_member_can(b.club_id, 2) then raise exception 'forbidden'; end if;            -- manager or owner, held to commit
  select * into prev from booking_desk_events where request_id = p_request;
  if found then
    -- the same request id may only replay the same act by the same person
    if prev.booking_id <> p_booking or prev.kind <> 'cancelled_after_arrival' or prev.reason is distinct from p_reason
       or prev.by_profile <> auth.uid() then raise exception 'request_conflict'; end if;
    return jsonb_build_object('booking', p_booking, 'reason', prev.reason, 'replayed', true,
                              'refund_due_cents', (select refund_due_cents from booking_money(p_booking)));
  end if;
  if p_reason is null or not (p_reason = any (cancel_after_arrival_reason_codes())) then raise exception 'bad_cancel_reason'; end if;
  if b.status <> 'confirmed' then raise exception 'not_confirmed'; end if;
  if b.arrived_at is null then raise exception 'not_arrived'; end if;                      -- the ordinary cancellation applies
  before := booking_money_figures(p_booking);
  perform settle_payment_on_cancel(p_booking, 'club');
  perform set_config('club090.cancel_after_arrival', 'on', true);
  update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = p_booking;
  perform set_config('club090.cancel_after_arrival', 'off', true);
  if b.credit_tx_id is not null then
    insert into credit_transactions (profile_id, delta, kind, booking_id, created_by) values (b.player_id, +1, 'refund', b.id, auth.uid());
  end if;
  insert into booking_desk_events (booking_id, club_id, kind, by_profile, late_minutes, money, request_id, reason)
  values (p_booking, b.club_id, 'cancelled_after_arrival', auth.uid(), 0, before, p_request, p_reason);
  return jsonb_build_object('booking', p_booking, 'reason', p_reason, 'replayed', false,
                            'refund_due_cents', (select refund_due_cents from booking_money(p_booking)));
end $$;
revoke all on function club_cancel_after_arrival(uuid, text, uuid) from public, anon;
grant execute on function club_cancel_after_arrival(uuid, text, uuid) to authenticated;
