-- 0148 (DRAFT, 10 Dec night) — shortening an existing booking (Paul approved development, 10 Dec; NOT activated).
-- Never in supabase/migrations; local scratch databases only until Paul approves 0.9.0.
--
-- shorten_booking: the desk makes a booking shorter, inside its own time (a later start, an earlier end, or both).
-- * No overlap is possible: the new time is inside the old one, on the same court; the freed time becomes bookable
--   when the change commits, never before (the court lock is held, as for every move).
-- * Price: exactly as a move of that length would be priced (move_price_plan): a desk booking follows the club's price
--   for the new length; an app booking that has an online court payment cannot change length ('paid_length_change').
--   The desk confirms the price it was shown (p_expected_price) and the times it saw (stale screen refused).
-- * MONEY POLICY (D-SH1, Paul to decide before anything is automatic): if the money already COLLECTED for the booking
--   is more than its new price, the shortening is REFUSED ('collected_exceeds_new_price') and nothing changes. There is
--   no automatic refund or adjustment: the owner first records what is given back (owner_money_entry refund) or decides
--   otherwise, then shortens. Draft setting club090.shorten_overpaid = 'refuse' (the only value implemented). If money
--   collected is at most the new price, the amount still owed simply becomes new price − collected.
-- * The ledger is never written by this function (the price is the booking's own, as for a move).
-- * Every shortening leaves an audit row (booking_changes): before and after times and prices, who, when, the money
--   figures before and after. Idempotent by request id.

create table if not exists booking_changes (
  id          bigint generated always as identity primary key,
  booking_id  uuid not null references bookings(id) on delete cascade,
  club_id     uuid not null references clubs(id),
  kind        text not null check (kind in ('shorten')),
  old_start   timestamptz not null, old_end timestamptz not null, new_start timestamptz not null, new_end timestamptz not null,
  old_price   numeric not null, new_price numeric not null,
  money_before jsonb not null, money_after jsonb not null,
  by_profile  uuid not null, at timestamptz not null default clock_timestamp(),
  request_id  uuid not null unique
);
alter table booking_changes enable row level security;                  -- no policy: definer functions only
revoke all on booking_changes from public, anon, authenticated;
-- (also in draft 0146; identical) booking_money's figures without its identifiers and status
create or replace function booking_money_figures(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(m) - 'status' - 'booking_id' - 'club_id' from booking_money(p_booking) m
$$;
revoke all on function booking_money_figures(uuid) from public, anon, authenticated;
insert into app_settings (key, value) values ('club090.shorten_overpaid', 'refuse') on conflict (key) do nothing;   -- D-SH1

create or replace function shorten_booking(p_booking uuid, p_start timestamptz, p_end timestamptz, p_expected_price numeric,
                                           p_seen_start timestamptz, p_seen_end timestamptz, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_court uuid; b bookings%rowtype; plan record; before jsonb; after jsonb; prev booking_changes%rowtype; m record;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  select court_id into v_court from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;   -- court, then booking
  select * into b from bookings where id = p_booking for update;
  perform require_club_rank(b.club_id, 1);
  select * into prev from booking_changes where request_id = p_request;
  if found then
    if prev.booking_id <> p_booking or prev.new_start <> p_start or prev.new_end <> p_end then raise exception 'request_conflict'; end if;
    return jsonb_build_object('start_at', prev.new_start, 'end_at', prev.new_end, 'price', prev.new_price, 'replayed', true);
  end if;
  if b.status <> 'confirmed' then raise exception 'not_confirmed'; end if;
  if b.court_id is null then raise exception 'not_a_court_booking'; end if;
  if b.start_at is distinct from p_seen_start or b.end_at is distinct from p_seen_end then raise exception 'booking_changed_elsewhere'; end if;
  if b.end_at <= now() then raise exception 'booking_ended'; end if;
  if p_start is null or p_end is null or p_start >= p_end then raise exception 'bad_range'; end if;
  if p_start < b.start_at or p_end > b.end_at then raise exception 'outside_booking'; end if;
  if p_start = b.start_at and p_end = b.end_at then raise exception 'not_shorter'; end if;
  if p_start < now() and p_start <> b.start_at then raise exception 'start_in_past'; end if;   -- a started booking keeps its start
  perform assert_valid_court_slot(b.club_id, b.court_id, p_start, p_end);                   -- whole slots, grid, hours
  -- the club's minimum length, as for every staff booking and move that changes a length (11 Dec: Aux's SH4 found the
  -- first version relied on assert_valid_court_slot for it, which checks the grid and hours but not the minimum)
  if (p_end - p_start) < make_interval(mins => (select min_booking_minutes from clubs where id = b.club_id)) then raise exception 'bad_duration'; end if;
  select * into plan from move_price_plan(b, b.court_id, p_start, p_end);
  if plan.kind = 'refused' then raise exception 'paid_length_change'; end if;
  if plan.new_price is distinct from p_expected_price then raise exception 'price_changed'; end if;
  before := booking_money_figures(p_booking);
  -- D-SH1: never an automatic refund. Collected = paid − refunded (online and at the desk), against the new price.
  select * into m from booking_money(p_booking);
  if (m.paid_cents - m.refunded_cents) > cents(plan.new_price) + coalesce((select sum(amount_cents) from club_ledger where booking_id = p_booking and kind = 'price_change'), 0)
     and coalesce((select value from app_settings where key = 'club090.shorten_overpaid'), 'refuse') = 'refuse' then
    raise exception 'collected_exceeds_new_price' using detail = (m.paid_cents - m.refunded_cents)::text || ' > ' || cents(plan.new_price)::text;
  end if;
  update bookings set start_at = p_start, end_at = p_end, price_usd = plan.new_price where id = p_booking;
  after := booking_money_figures(p_booking);
  insert into booking_changes (booking_id, club_id, kind, old_start, old_end, new_start, new_end, old_price, new_price, money_before, money_after, by_profile, request_id)
  values (p_booking, b.club_id, 'shorten', b.start_at, b.end_at, p_start, p_end, b.price_usd, plan.new_price, before, after, auth.uid(), p_request);
  return jsonb_build_object('start_at', p_start, 'end_at', p_end, 'price', plan.new_price, 'replayed', false);
end $$;
revoke all on function shorten_booking(uuid, timestamptz, timestamptz, numeric, timestamptz, timestamptz, uuid) from public, anon, authenticated;
grant execute on function shorten_booking(uuid, timestamptz, timestamptz, numeric, timestamptz, timestamptz, uuid) to authenticated;
