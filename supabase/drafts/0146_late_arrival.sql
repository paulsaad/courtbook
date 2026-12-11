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
  kind        text not null check (kind in ('late_arrival', 'arrival_after_no_show')),
  at          timestamptz not null default clock_timestamp(),
  by_profile  uuid not null,
  late_minutes int not null check (late_minutes >= 0),
  money       jsonb not null,                    -- booking_money's figures, identical before and after
  request_id  uuid not null unique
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
