-- 0149 (DRAFT, 10 Dec night) — staff-proposed rescheduling, accepted by the player (Paul approved development, 10 Dec;
-- NOT activated). Never in supabase/migrations; local scratch databases only until Paul approves 0.9.0.
--
-- The desk proposes a new court and time for a player's booking; the player accepts or declines in the app.
-- * The ORIGINAL booking stays exactly as it is, valid and playable, until an acceptance commits. Acceptance moves the
--   booking itself (same id, same money record) in one transaction, under the same locks as a desk move (courts in
--   order, then the booking): either it moves, or nothing changes.
-- * A proposal reserves NOTHING. Anyone may book the proposed time meanwhile; then the acceptance fails ('slot_taken'),
--   the proposal is recorded as failed, and the original booking stays. Two proposals for one time: the first accepted
--   wins (the exclusion constraint decides; the other fails the same way).
-- * Expiry: a proposal is open until the earliest of (a) the time the desk gave (default 24 h, at most 72 h), (b) the
--   original booking's start, (c) the proposed start. Past that it is 'expired' (checked at every read and at
--   acceptance; expire_reschedule_proposals marks them for the record).
-- * Stale state: at acceptance the booking must still be where the proposal saw it ('booking_changed'), still confirmed
--   ('not_confirmed'), and the price must still be the one proposed ('price_changed': the club's prices changed; the desk
--   proposes again). Each of these marks the proposal failed and leaves the booking as it is.
-- * Money: priced exactly as a desk move (move_price_plan). A booking with an online court payment cannot change length
--   (refused at proposal). If money already collected exceeds the proposed price, it is refused (as D-SH1: no automatic
--   refund). The ledger is never written.
-- * Who: any desk role of the booking's club proposes and withdraws; only the booking's own player sees, accepts or
--   declines. Walk-ins have no player: the desk moves them directly (move_booking_priced).
-- * One open proposal per booking. Every proposal and every decision keeps who and when.

create table if not exists booking_proposals (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references bookings(id) on delete cascade,
  club_id     uuid not null references clubs(id),
  player_id   uuid not null,
  court_id    uuid not null references courts(id),
  start_at    timestamptz not null, end_at timestamptz not null,
  price       numeric not null,
  seen_court  uuid not null, seen_start timestamptz not null, seen_end timestamptz not null, seen_price numeric not null,
  proposed_by uuid not null, proposed_at timestamptz not null default clock_timestamp(),
  expires_at  timestamptz not null,
  status      text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn', 'expired', 'failed')),
  decided_at  timestamptz, decided_by uuid, failure text,
  request_id  uuid not null unique
);
create unique index if not exists booking_proposals_one_open on booking_proposals (booking_id) where status = 'open';
create index if not exists booking_proposals_player on booking_proposals (player_id, status);
alter table booking_proposals enable row level security;                -- no policy: definer functions only
revoke all on booking_proposals from public, anon, authenticated;

-- the status as of now (an open proposal past its time is expired, whatever the row says yet)
create or replace function proposal_status(p booking_proposals) returns text language sql stable as $$
  select case when p.status = 'open' and p.expires_at <= now() then 'expired' else p.status end $$;
revoke all on function proposal_status(booking_proposals) from public, anon, authenticated;

create or replace function propose_reschedule(p_booking uuid, p_court uuid, p_start timestamptz, p_end timestamptz,
                                              p_expected_price numeric, p_seen_court uuid, p_seen_start timestamptz,
                                              p_seen_end timestamptz, p_valid_minutes int, p_request uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; plan record; prev booking_proposals%rowtype; m record; v_id uuid; v_exp timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  select * into b from bookings where id = p_booking for no key update;
  if not found then raise exception 'forbidden'; end if;
  perform require_club_rank(b.club_id, 1);
  select * into prev from booking_proposals where request_id = p_request;
  if found then
    if prev.booking_id <> p_booking or prev.court_id <> p_court or prev.start_at <> p_start or prev.end_at <> p_end then raise exception 'request_conflict'; end if;
    return prev.id;
  end if;
  if b.player_id is null then raise exception 'not_player_booking'; end if;               -- a walk-in: move it directly
  if b.status <> 'confirmed' then raise exception 'not_confirmed'; end if;
  if b.court_id is distinct from p_seen_court or b.start_at is distinct from p_seen_start or b.end_at is distinct from p_seen_end then
    raise exception 'booking_changed_elsewhere';
  end if;
  if b.start_at <= now() then raise exception 'booking_started'; end if;
  if p_start <= now() then raise exception 'move_into_past'; end if;
  if p_court = b.court_id and p_start = b.start_at and p_end = b.end_at then raise exception 'not_a_change'; end if;
  if not exists (select 1 from courts where id = p_court and club_id = b.club_id and active) then raise exception 'court_not_found'; end if;
  perform assert_valid_court_slot(b.club_id, p_court, p_start, p_end);
  select * into plan from move_price_plan(b, p_court, p_start, p_end);
  if plan.kind = 'refused' then raise exception 'paid_length_change'; end if;
  if plan.new_price is distinct from p_expected_price then raise exception 'price_changed'; end if;
  select * into m from booking_money(p_booking);
  if (m.paid_cents - m.refunded_cents) > cents(plan.new_price) then raise exception 'collected_exceeds_new_price'; end if;
  if exists (select 1 from booking_proposals x where x.booking_id = p_booking and proposal_status(x) = 'open') then raise exception 'proposal_open'; end if;
  update booking_proposals x set status = 'expired' where x.booking_id = p_booking and x.status = 'open';   -- past their time
  if p_valid_minutes is not null and (p_valid_minutes < 10 or p_valid_minutes > 72 * 60) then raise exception 'bad_validity'; end if;
  v_exp := least(now() + make_interval(mins => coalesce(p_valid_minutes, 24 * 60)), b.start_at, p_start);
  insert into booking_proposals (booking_id, club_id, player_id, court_id, start_at, end_at, price, seen_court, seen_start, seen_end,
                                 seen_price, proposed_by, expires_at, request_id)
  values (p_booking, b.club_id, b.player_id, p_court, p_start, p_end, plan.new_price, b.court_id, b.start_at, b.end_at,
          b.price_usd, auth.uid(), v_exp, p_request)
  returning id into v_id;
  return v_id;
end $$;

-- the player's own open (and recently decided) proposals
create or replace function my_reschedule_proposals()
returns table (proposal_id uuid, booking_id uuid, club_name text, status text, from_court text, from_start timestamptz,
               from_end timestamptz, to_court text, to_start timestamptz, to_end timestamptz, price numeric, current_price numeric,
               expires_at timestamptz, failure text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
  select p.id, p.booking_id, c.name, proposal_status(p), kf.name, p.seen_start, p.seen_end, kt.name, p.start_at, p.end_at, p.price,
         p.seen_price, p.expires_at, p.failure
    from booking_proposals p join clubs c on c.id = p.club_id join courts kf on kf.id = p.seen_court join courts kt on kt.id = p.court_id
   where p.player_id = auth.uid() and (p.status = 'open' or p.decided_at > now() - interval '7 days')
   order by p.proposed_at desc;
end $$;

-- the desk's view of a club's proposals
create or replace function desk_reschedule_proposals(p_club uuid)
returns table (proposal_id uuid, booking_id uuid, status text, to_court uuid, to_start timestamptz, to_end timestamptz, price numeric,
               proposed_by_name text, proposed_at timestamptz, expires_at timestamptz, decided_at timestamptz, failure text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  return query
  select p.id, p.booking_id, proposal_status(p), p.court_id, p.start_at, p.end_at, p.price, pr.name, p.proposed_at, p.expires_at, p.decided_at, p.failure
    from booking_proposals p left join profiles pr on pr.id = p.proposed_by
   where p.club_id = p_club and (p.status = 'open' or p.decided_at > now() - interval '7 days')
   order by p.proposed_at desc;
end $$;

-- close a proposal that did not go through, for the record (inside the caller's transaction)
create or replace function reschedule_fail(p_id uuid, p_status text, p_reason text) returns jsonb
language sql security definer set search_path = public as $$
  update booking_proposals set status = p_status, decided_at = clock_timestamp(), decided_by = auth.uid(), failure = p_reason where id = p_id;
  select jsonb_build_object('status', p_status, 'reason', p_reason);
$$;
revoke all on function reschedule_fail(uuid, text, text) from public, anon, authenticated;

-- the player accepts: the booking moves (atomically), or the proposal fails and the booking stays
create or replace function accept_reschedule(p_proposal uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p booking_proposals%rowtype; b bookings%rowtype; plan record; m record;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into p from booking_proposals where id = p_proposal;
  if not found or p.player_id <> auth.uid() then raise exception 'not_found'; end if;
  perform lock_courts(array[p.seen_court, p.court_id]);                -- courts in order, then the booking, as a move
  select * into b from bookings where id = p.booking_id for update;
  select * into p from booking_proposals where id = p_proposal for update;
  if p.status = 'accepted' then return jsonb_build_object('status', 'accepted', 'replayed', true); end if;
  if p.status <> 'open' then return jsonb_build_object('status', p.status, 'reason', p.failure, 'replayed', true); end if;
  if p.expires_at <= now() then return reschedule_fail(p.id, 'expired', 'expired'); end if;
  if b.status <> 'confirmed' then return reschedule_fail(p.id, 'failed', 'not_confirmed'); end if;
  if b.court_id <> p.seen_court or b.start_at <> p.seen_start or b.end_at <> p.seen_end then return reschedule_fail(p.id, 'failed', 'booking_changed'); end if;
  select * into plan from move_price_plan(b, p.court_id, p.start_at, p.end_at);
  if plan.kind = 'refused' then return reschedule_fail(p.id, 'failed', 'paid_length_change'); end if;
  if plan.new_price is distinct from p.price then return reschedule_fail(p.id, 'failed', 'price_changed'); end if;
  select * into m from booking_money(b.id);
  if (m.paid_cents - m.refunded_cents) > cents(plan.new_price) then return reschedule_fail(p.id, 'failed', 'collected_exceeds_new_price'); end if;
  begin
    update bookings set court_id = p.court_id, start_at = p.start_at, end_at = p.end_at, price_usd = plan.new_price where id = b.id;
  exception
    when exclusion_violation then return reschedule_fail(p.id, 'failed', 'slot_taken');           -- someone booked it meanwhile
    when raise_exception then return reschedule_fail(p.id, 'failed', sqlerrm);                        -- hours, a block, a court closed
  end;
  update booking_proposals set status = 'accepted', decided_at = clock_timestamp(), decided_by = auth.uid() where id = p.id;
  return jsonb_build_object('status', 'accepted', 'replayed', false, 'start_at', p.start_at, 'end_at', p.end_at, 'price', plan.new_price);
end $$;

create or replace function decline_reschedule(p_proposal uuid) returns text
language plpgsql security definer set search_path = public as $$
declare p booking_proposals%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into p from booking_proposals where id = p_proposal for update;
  if not found or p.player_id <> auth.uid() then raise exception 'not_found'; end if;
  if proposal_status(p) <> 'open' then return proposal_status(p); end if;
  update booking_proposals set status = 'declined', decided_at = clock_timestamp(), decided_by = auth.uid() where id = p.id;
  return 'declined';
end $$;

create or replace function withdraw_reschedule(p_proposal uuid) returns text
language plpgsql security definer set search_path = public as $$
declare p booking_proposals%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into p from booking_proposals where id = p_proposal for update;
  if not found then raise exception 'forbidden'; end if;
  perform require_club_rank(p.club_id, 1);
  if proposal_status(p) <> 'open' then return proposal_status(p); end if;
  update booking_proposals set status = 'withdrawn', decided_at = clock_timestamp(), decided_by = auth.uid() where id = p.id;
  return 'withdrawn';
end $$;

-- for the record: open proposals past their time become expired (the worker; reads already treat them as expired)
create or replace function expire_reschedule_proposals() returns int language sql security definer set search_path = public as $$
  with x as (update booking_proposals set status = 'expired', decided_at = clock_timestamp() where status = 'open' and expires_at <= now() returning 1)
  select count(*)::int from x $$;

revoke all on function propose_reschedule(uuid, uuid, timestamptz, timestamptz, numeric, uuid, timestamptz, timestamptz, int, uuid),
  my_reschedule_proposals(), desk_reschedule_proposals(uuid), accept_reschedule(uuid), decline_reschedule(uuid),
  withdraw_reschedule(uuid), expire_reschedule_proposals() from public, anon, authenticated;
grant execute on function propose_reschedule(uuid, uuid, timestamptz, timestamptz, numeric, uuid, timestamptz, timestamptz, int, uuid),
  my_reschedule_proposals(), desk_reschedule_proposals(uuid), accept_reschedule(uuid), decline_reschedule(uuid),
  withdraw_reschedule(uuid) to authenticated;
grant execute on function expire_reschedule_proposals() to service_role;
