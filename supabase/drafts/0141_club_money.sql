-- DRAFT 0141 — money at the club (0.9.0, Track B). NOT in supabase/migrations: local databases only
-- (supabase/tests/club090/build.sh). Source: the 7–8 Dec prototype supabase/prototypes/reception_money (rules RM1–RM10,
-- docs/club/RECEPTION-AND-MONEY.md), unchanged. Recording what the club collected never starts online payment: the
-- ledger is separate from payments/fee_charges (provider money). OPEN for Paul: RM0 (does the pilot club record
-- payments in MatchSlot at all?) and RM1–RM10 as written.
-- PROTOTYPE (7 Dec, campaign §12–§14): reception money and the club's daily financial report. NOT a migration.
-- Applied by build.sh on top of the club-roles prototype (proto_club_roles), in a disposable database only.
-- It implements Main's RECOMMENDED answers to RM1–RM10 (PR #287) so they can be tried; none is approved:
--   RM1 USD only · RM2 no conversion · RM3 partial payments · RM4 no overpayment · RM5 own void within 24 h while
--   the drawer is open, otherwise an owner adjustment · RM6 cancellation rules · RM7 no-show stays owed · RM8 refunds
--   by the owner · RM9 a note for any drawer difference · RM10 a price change moves the amount owed.
-- Money is integer cents (bigint). No floating point anywhere. Every correction is a new row; nothing is erased.

-- 1. what the reception needs to know about a cancellation (today only the payment row knows if the club caused it)
alter table bookings add column if not exists cancelled_cause text check (cancelled_cause in ('player', 'club', 'account_deleted', 'platform'));

-- 2. cash drawer sessions (RM9): one open session per person per club
create table if not exists cash_sessions (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs(id),
  opened_by uuid not null, opened_at timestamptz not null default now(),
  float_cents bigint not null check (float_cents >= 0),
  closed_at timestamptz, counted_cents bigint, expected_cents bigint, difference_note text,
  check ((closed_at is null) = (counted_cents is null))
);
create unique index if not exists one_open_session on cash_sessions (club_id, opened_by) where closed_at is null;
alter table cash_sessions enable row level security;
revoke all on cash_sessions from public, anon, authenticated;

-- 3. the ledger: append-only, one row per money event at the club
create table if not exists club_ledger (
  id bigint generated always as identity primary key,
  club_id uuid not null references clubs(id),
  booking_id uuid references bookings(id),
  kind text not null check (kind in ('payment', 'void', 'refund', 'adjustment', 'waiver', 'price_change')),
  method text check (method in ('cash', 'card')),   -- F6 (review 10 Dec): the methods the contract documents; no others
  amount_cents bigint not null,          -- payment/refund/waiver > 0; void = minus the voided payment; adjustment +/-
  currency text not null default 'USD' check (currency = 'USD'),   -- RM1/RM2
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  session_id uuid references cash_sessions(id),
  voids_id bigint references club_ledger(id),
  reason text,
  request_id uuid not null,
  unique (club_id, request_id)           -- a retried tap never records twice
);
create unique index if not exists one_void_per_entry on club_ledger (voids_id) where kind = 'void';
create index if not exists club_ledger_club_at on club_ledger (club_id, recorded_at);
create index if not exists club_ledger_booking on club_ledger (booking_id);
alter table club_ledger enable row level security;
revoke all on club_ledger from public, anon, authenticated;
create or replace function club_ledger_immutable() returns trigger language plpgsql as $$ begin raise exception 'ledger_append_only'; end $$;
drop trigger if exists club_ledger_immutable on club_ledger;
create trigger club_ledger_immutable before update or delete on club_ledger for each row execute function club_ledger_immutable();

create or replace function cents(p numeric) returns bigint language sql immutable as $$ select round(coalesce(p, 0) * 100)::bigint $$;

-- 4. what a booking owes AT THE CLUB, and what has happened to it (one definition, used by the desk and the report)
-- price at the club: the court price unless it was paid online (court_and_fee); MatchSlot's fee is never paid at the club.
create or replace function booking_money(p_booking uuid)
returns table (booking_id uuid, club_id uuid, status text, price_cents bigint, due_cents bigint, paid_cents bigint,
               refunded_cents bigint, waived_cents bigint, adjusted_cents bigint, outstanding_cents bigint, refund_due_cents bigint,
               paid_online boolean,
               owes boolean,          -- R3 (review 10 Dec): the booking is chargeable at all (played, no-show, late cancel, or not yet played)
               gross_cents bigint)    -- R3: the court price as it stands (price + price changes), wherever it was paid
language sql stable security definer set search_path = public as $$
  with b as (select * from bookings where id = p_booking),
  p as (select kind, status from payments where booking_id = p_booking),
  online as (select exists (select 1 from p where coalesce(kind, 'court_and_fee') = 'court_and_fee' and status in ('paid', 'refund_due', 'refunded')) v),
  l as (select coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0) paid,
               coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) refunded,
               coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0) waived,
               coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) adjusted,
               coalesce(sum(amount_cents) filter (where kind = 'price_change'), 0) repriced
          from club_ledger where booking_id = p_booking),
  d as (
    select b.*, (select v from online) online_v, l.*,
           case when (select v from online) then 0 else cents(b.price_usd) end price_c,
           case
             when b.status in ('pending', 'expired') then false
             when b.status = 'cancelled' and b.cancelled_cause in ('club', 'platform', 'account_deleted') then false          -- RM6
             when b.status = 'cancelled' and b.cancelled_at < b.start_at - make_interval(hours =>
                    least(b.cancel_cutoff_hours, (select cancel_cutoff_hours from clubs where id = b.club_id))) then false     -- RM6, enforced cutoff
             else true                                                                                                          -- confirmed, no-show (RM7), late cancel
           end owes
      from b, l)
  -- WS7 (conservation.sh found it): ONE balance. What the club has kept in money (paid − refunded) and given in credit
  -- (waived + adjusted) against what is due. Positive: the player still owes it. Negative: owed back, but never more
  -- money than the club actually kept (a waiver or a credit is not cash to hand back). Before, outstanding ignored
  -- refunds and refund due ignored credits, so both could be above zero at once (C2) and a refund followed by a
  -- dearer move was never owed again (C7).
  , n as (select d.*, case when d.owes then d.price_c + d.repriced else 0 end due_c from d)
  select n.id, n.club_id, n.status::text, n.price_c, n.due_c,
         n.paid, n.refunded, n.waived, n.adjusted,
         greatest(n.due_c - (n.paid - n.refunded) - n.waived - n.adjusted, 0),
         greatest(least(-(n.due_c - (n.paid - n.refunded) - n.waived - n.adjusted), n.paid - n.refunded), 0),
         n.online_v, n.owes, cents(n.price_usd) + n.repriced
    from n
$$;
revoke all on function booking_money(uuid) from public, anon, authenticated;

-- 4b. the business rules still waiting for Paul (DECISIONS.md), as settings with today's draft value, in ONE place:
-- app_settings key 'club090.<name>'; changing one needs no code change and is visible in the permission tests.
create or replace function club_policy_int(p_name text) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select value::int from app_settings where key = 'club090.' || p_name and value ~ '^[0-9]+$'),
                  case p_name when 'manager_money_days' then 2 end)
$$;

-- 5. desk operations
create or replace function open_cash_session(p_club uuid, p_float_cents bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  perform require_club_rank(p_club, 1);
  if p_float_cents is null or p_float_cents < 0 then raise exception 'bad_amount'; end if;
  insert into cash_sessions (club_id, opened_by, float_cents) values (p_club, auth.uid(), p_float_cents) returning id into s;
  return s;
exception when unique_violation then raise exception 'session_already_open';
end $$;

-- Lock order (R2, review 10 Dec), the same in every desk function, so no two can wait on each other in a circle:
--   ledger entry (void only)  →  booking  →  cash session.
-- close_cash_session takes the session alone. A payment or a void locks its drawer FOR SHARE after the booking and
-- re-checks that it is still open; the close locks it FOR UPDATE, so it waits for every payment or void already
-- holding the drawer, and anything arriving after the close finds the drawer closed. A closed drawer never receives
-- another entry, and its expected total counts exactly the entries that committed before it closed (stress S9–S11).
create or replace function desk_method(p_method text) returns text language sql immutable as $$
  select case when lower(btrim(p_method)) in ('cash', 'card') then lower(btrim(p_method)) end   -- F6: cash and card only
$$;

create or replace function record_reception_payment(p_booking uuid, p_amount_cents bigint, p_method text, p_request uuid)
returns table (entry_id bigint, outstanding_cents bigint, replayed boolean)
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; m record; s uuid; e club_ledger%rowtype; v_method text := desk_method(p_method);
begin
  if p_request is null then raise exception 'request_required'; end if;
  select * into b from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  perform require_club_rank(b.club_id, 1);                                     -- rechecked on every call (§13 role revoked)
  -- R1 (review 10 Dec): a request id names ONE payment: its kind, booking, amount, method and author. Anything else
  -- under the same id is request_conflict, never the first answer.
  select * into e from club_ledger where club_id = b.club_id and request_id = p_request;
  if found then                                                                -- a retried tap: the first answer again
    if e.kind <> 'payment' or e.booking_id is distinct from p_booking or e.amount_cents is distinct from p_amount_cents
       or e.method is distinct from v_method or e.recorded_by <> auth.uid() then raise exception 'request_conflict'; end if;
    return query select e.id, (select x.outstanding_cents from booking_money(p_booking) x), true; return;
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'bad_amount'; end if;
  if v_method is null then raise exception 'bad_method'; end if;
  perform 1 from bookings where id = p_booking for update;                     -- two desks, one booking: one at a time
  -- 0141b: again under the booking lock. A retry sent while the first call was still running found nothing above;
  -- once the first has committed (we waited for its lock) it is the same request: answer it, don't refuse it as
  -- "more than owed" (C4 stress S1; CONTROL=prelock shows the old answer). R1: the same full comparison.
  select * into e from club_ledger where club_id = b.club_id and request_id = p_request;
  if found then
    if e.kind <> 'payment' or e.booking_id is distinct from p_booking or e.amount_cents is distinct from p_amount_cents
       or e.method is distinct from v_method or e.recorded_by <> auth.uid() then raise exception 'request_conflict'; end if;
    return query select e.id, (select x.outstanding_cents from booking_money(p_booking) x), true; return;
  end if;
  select * into m from booking_money(p_booking);
  if m.paid_online then raise exception 'paid_online'; end if;
  if p_amount_cents > m.outstanding_cents then raise exception 'more_than_owed'; end if;        -- RM4 (also: nothing owed)
  -- R2: the drawer, locked and re-checked after the booking (see the lock order above)
  select id into s from cash_sessions where club_id = b.club_id and opened_by = auth.uid() and closed_at is null for share;
  if v_method = 'cash' and s is null then raise exception 'no_open_session'; end if;
  insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, session_id, request_id)
  values (b.club_id, p_booking, 'payment', v_method, p_amount_cents, auth.uid(), s, p_request) returning id into e.id;
  return query select e.id, (select x.outstanding_cents from booking_money(p_booking) x), false;
end $$;

-- RM5: the person who recorded it, within 24 h, while their drawer is open; anything else is an owner adjustment
create or replace function void_reception_payment(p_entry bigint, p_reason text, p_request uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare e club_ledger%rowtype; x club_ledger%rowtype; v bigint; c text;
begin
  if p_request is null then raise exception 'request_required'; end if;
  select * into e from club_ledger where id = p_entry for update;
  if not found or e.kind <> 'payment' then raise exception 'not_found'; end if;
  perform require_club_rank(e.club_id, 1);
  if e.recorded_by <> auth.uid() then raise exception 'not_your_entry'; end if;
  -- R5 (review 10 Dec): a void that already succeeded is answered again, even after its drawer closed or 24 h passed
  -- (the caller's rank and authorship are still checked above); only a NEW void meets the time and drawer rules.
  select * into x from club_ledger where club_id = e.club_id and request_id = p_request;
  if found then
    if x.kind <> 'void' or x.voids_id is distinct from e.id or x.recorded_by <> auth.uid()
       or x.reason is distinct from btrim(p_reason) then raise exception 'request_conflict'; end if;
    return x.id;
  end if;
  if e.recorded_at < now() - interval '24 hours' then raise exception 'too_late_ask_owner'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  -- WS7 (conservation.sh found it): a payment part of which was already handed back cannot be voided at the desk; the
  -- club would then record handing back money it no longer records receiving. The owner corrects it instead.
  perform 1 from bookings where id = e.booking_id for update;
  -- 0141b + R5: the same void sent while the first was running: its first answer, after the lock
  select * into x from club_ledger where club_id = e.club_id and request_id = p_request;
  if found then
    if x.kind <> 'void' or x.voids_id is distinct from e.id or x.recorded_by <> auth.uid()
       or x.reason is distinct from btrim(p_reason) then raise exception 'request_conflict'; end if;
    return x.id;
  end if;
  -- R2: the drawer, locked after the booking and re-checked: a void never lands in a closed drawer
  if e.session_id is not null then
    perform 1 from cash_sessions where id = e.session_id and closed_at is null for share;
    if not found then raise exception 'session_closed_ask_owner'; end if;
  end if;
  if exists (select 1 from club_ledger where voids_id = e.id and kind = 'void') then raise exception 'already_voided'; end if;
  if (select y.paid_cents - e.amount_cents < y.refunded_cents from booking_money(e.booking_id) y) then raise exception 'refunded_ask_owner'; end if;
  insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, session_id, voids_id, reason, request_id)
  values (e.club_id, e.booking_id, 'void', e.method, -e.amount_cents, auth.uid(), e.session_id, e.id, btrim(p_reason), p_request) returning id into v;
  return v;
exception when unique_violation then
  get stacked diagnostics c = constraint_name;
  if c = 'one_void_per_entry' then raise exception 'already_voided'; end if;
  raise exception 'request_conflict';
end $$;

-- owner only (RM8, matrix): refund handed back, waiver, adjustment (+/-, with a reason)
create or replace function owner_money_entry(p_booking uuid, p_kind text, p_amount_cents bigint, p_method text, p_reason text, p_request uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; m record; x club_ledger%rowtype; v bigint;
        v_method text := case when p_kind = 'refund' then coalesce(desk_method(p_method), case when p_method is null then 'cash' end) end;
begin
  if p_request is null then raise exception 'request_required'; end if;    -- R4
  select * into b from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  perform require_club_rank(b.club_id, 3);
  if p_kind not in ('refund', 'waiver', 'adjustment') then raise exception 'bad_kind'; end if;
  if p_kind = 'refund' and v_method is null then raise exception 'bad_method'; end if;
  if p_kind <> 'refund' and p_method is not null then raise exception 'bad_method'; end if;   -- only a refund moves money
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if p_amount_cents is null or p_amount_cents = 0 or (p_kind <> 'adjustment' and p_amount_cents < 0) then raise exception 'bad_amount'; end if;
  perform 1 from bookings where id = p_booking for update;
  -- 0141b + R4 (review 10 Dec): the same entry sent again: its first answer. The identity is the whole request:
  -- booking, kind, amount, method, reason and author. The same id for anything else: request_conflict.
  select * into x from club_ledger where club_id = b.club_id and request_id = p_request;
  if found then
    if x.booking_id is distinct from p_booking or x.kind <> p_kind or x.amount_cents <> p_amount_cents
       or x.method is distinct from v_method or x.reason is distinct from btrim(p_reason) or x.recorded_by <> auth.uid() then
      raise exception 'request_conflict';
    end if;
    return x.id;
  end if;
  select * into m from booking_money(p_booking);
  if p_kind = 'refund' and p_amount_cents > m.refund_due_cents then raise exception 'more_than_refund_due'; end if;
  if p_kind = 'waiver' and p_amount_cents > m.outstanding_cents then raise exception 'more_than_owed'; end if;
  insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, reason, request_id)
  values (b.club_id, p_booking, p_kind, v_method, p_amount_cents, auth.uid(), btrim(p_reason), p_request)
  returning id into v;
  return v;
exception when unique_violation then raise exception 'request_conflict';
end $$;

-- RM10: a move to a dearer or cheaper slot after payment records the difference (called by the move, prototype hook)
create or replace function record_price_change(p_booking uuid, p_old numeric, p_new numeric) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype;
begin
  select * into b from bookings where id = p_booking;
  if cents(p_new) = cents(p_old) then return; end if;
  insert into club_ledger (club_id, booking_id, kind, amount_cents, recorded_by, reason, request_id)
  values (b.club_id, p_booking, 'price_change', cents(p_new) - cents(p_old), coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'), 'moved', gen_random_uuid());
end $$;

-- RM9: close the drawer; expected = float + cash in − cash refunds from this drawer; a difference needs a note
create or replace function close_cash_session(p_session uuid, p_counted_cents bigint, p_note text) returns bigint
language plpgsql security definer set search_path = public as $$
declare s cash_sessions%rowtype; exp bigint;
begin
  -- R2: FOR UPDATE waits for every payment or void holding this drawer FOR SHARE; the total below then counts them all
  select * into s from cash_sessions where id = p_session for update;
  if not found or s.opened_by <> auth.uid() then raise exception 'not_found'; end if;
  perform require_club_rank(s.club_id, 1);
  if s.closed_at is not null then raise exception 'session_closed'; end if;
  exp := s.float_cents + coalesce((select sum(amount_cents) from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment', 'void')), 0);
  if p_counted_cents is null or p_counted_cents < 0 then raise exception 'bad_amount'; end if;
  if p_counted_cents <> exp and coalesce(btrim(p_note), '') = '' then raise exception 'note_required'; end if;
  update cash_sessions set closed_at = now(), counted_cents = p_counted_cents, expected_cents = exp, difference_note = nullif(btrim(p_note), '') where id = s.id;
  return p_counted_cents - exp;
end $$;

-- 6. the report. Five dates kept apart (§13): booked on · played on · money received on · refunded on · settled on.
-- Days are the club's local days, converted once: [local midnight, next local midnight) in UTC.
-- R3 (review 10 Dec): service value, money and debt are separate columns, each with one definition:
--   reserved_future_cents  confirmed bookings of that day NOT yet finished: value booked, not earned
--   earned_cents           the court price (as it stands, wherever paid) of bookings of that day that are chargeable
--                          now: played (finished), no-show, or cancelled inside the cut-off by the player
--   cash/card_received     money recorded at the desk that day (net of voids); online_received: paid online that day
--   waived_cents           waivers recorded that day (debt given up, not money)
--   outstanding_cents      of that day's chargeable bookings, what is still owed now
-- A future booking is never revenue and never debt; a waived booking keeps its earned price and shows the waiver.
create or replace function club_period_report(p_club uuid, p_from date, p_to date)
returns table (day date,
  bookings_made int, bookings_played int, bookings_upcoming int, no_shows int, cancelled int, late_cancellations int,
  reserved_future_cents bigint, earned_cents bigint,
  cash_received_cents bigint, card_received_cents bigint, online_received_cents bigint, platform_fee_cents bigint,
  refunds_at_club_cents bigint, refunds_online_cents bigint,
  waived_cents bigint, adjustments_cents bigint, outstanding_cents bigint, settled_cents bigint)
language plpgsql stable security definer set search_path = public as $$
declare tz text; r int;
begin
  r := club_rank(p_club);
  select timezone into tz from clubs where id = p_club;
  -- managers: a window counted in the CLUB'S days (current_date is the server's UTC date: wrong around midnight);
  -- its length is a setting until Paul decides (D-M1: 2 days now; the reviewer recommends the full 93)
  if not (r >= 3 or is_admin() or (r = 2 and p_from >= (now() at time zone tz)::date - (club_policy_int('manager_money_days') - 1)))
    then raise exception 'forbidden'; end if;
  if p_to < p_from or p_to - p_from > 92 then raise exception 'bad_range'; end if;
  return query
  with days as (select g::date as dy, (g::date::timestamp at time zone tz) t0, ((g::date + 1)::timestamp at time zone tz) t1 from generate_series(p_from, p_to, interval '1 day') g),
  span as (select min(t0) t0, max(t1) t1 from days),
  bk as (select b.id, b.start_at, b.end_at, b.created_at, b.status, m.gross_cents, m.outstanding_cents ow, m.owes,
                (b.status = 'confirmed' and b.end_at <= now()) as played,
                (b.status = 'confirmed' and b.end_at > now()) as upcoming,
                (b.status = 'cancelled' and m.owes) as late_cancel
           from bookings b, span cross join lateral booking_money(b.id) m
          where b.club_id = p_club and ((b.start_at >= span.t0 and b.start_at < span.t1) or (b.created_at >= span.t0 and b.created_at < span.t1))),
  lg as (select l.* from club_ledger l, span where l.club_id = p_club and l.recorded_at >= span.t0 and l.recorded_at < span.t1)
  select d.dy,
    (select count(*)::int from bk where bk.created_at >= d.t0 and bk.created_at < d.t1 and bk.status <> 'expired'),
    (select count(*)::int from bk where bk.start_at >= d.t0 and bk.start_at < d.t1 and bk.played),
    (select count(*)::int from bk where bk.start_at >= d.t0 and bk.start_at < d.t1 and bk.upcoming),
    (select count(*)::int from bk where bk.start_at >= d.t0 and bk.start_at < d.t1 and bk.status = 'no_show'),
    (select count(*)::int from bk where bk.start_at >= d.t0 and bk.start_at < d.t1 and bk.status = 'cancelled'),
    (select count(*)::int from bk where bk.start_at >= d.t0 and bk.start_at < d.t1 and bk.late_cancel),
    (select coalesce(sum(bk.gross_cents), 0)::bigint from bk where bk.start_at >= d.t0 and bk.start_at < d.t1 and bk.upcoming),
    (select coalesce(sum(bk.gross_cents), 0)::bigint from bk where bk.start_at >= d.t0 and bk.start_at < d.t1
       and (bk.played or bk.status = 'no_show' or bk.late_cancel)),
    (select coalesce(sum(l.amount_cents), 0)::bigint from lg l where l.kind in ('payment', 'void') and l.method = 'cash' and l.recorded_at >= d.t0 and l.recorded_at < d.t1),
    (select coalesce(sum(l.amount_cents), 0)::bigint from lg l where l.kind in ('payment', 'void') and l.method = 'card' and l.recorded_at >= d.t0 and l.recorded_at < d.t1),
    (select coalesce(sum(cents(p.amount_usd)), 0)::bigint from payments p where p.club_id = p_club and coalesce(p.kind, 'court_and_fee') = 'court_and_fee' and p.paid_at >= d.t0 and p.paid_at < d.t1 and p.collected),
    (select coalesce(sum(cents(p.fee_usd)), 0)::bigint from payments p where p.club_id = p_club and p.paid_at >= d.t0 and p.paid_at < d.t1 and p.collected),
    (select coalesce(sum(l.amount_cents), 0)::bigint from lg l where l.kind = 'refund' and l.recorded_at >= d.t0 and l.recorded_at < d.t1),
    (select coalesce(sum(cents(p.total_usd)), 0)::bigint from payments p where p.club_id = p_club and p.refunded_at >= d.t0 and p.refunded_at < d.t1),
    (select coalesce(sum(l.amount_cents), 0)::bigint from lg l where l.kind = 'waiver' and l.recorded_at >= d.t0 and l.recorded_at < d.t1),
    (select coalesce(sum(l.amount_cents), 0)::bigint from lg l where l.kind = 'adjustment' and l.recorded_at >= d.t0 and l.recorded_at < d.t1),
    (select coalesce(sum(bk.ow), 0)::bigint from bk where bk.start_at >= d.t0 and bk.start_at < d.t1
       and (bk.played or bk.status = 'no_show' or bk.late_cancel)),
    (select coalesce(sum(cents(o.amount_usd)), 0)::bigint from club_payouts o where o.club_id = p_club and o.paid_at = d.dy)
  from days d order by d.dy;
end $$;

grant execute on function open_cash_session(uuid, bigint), record_reception_payment(uuid, bigint, text, uuid), void_reception_payment(bigint, text, uuid),
  owner_money_entry(uuid, text, bigint, text, text, uuid), close_cash_session(uuid, bigint, text), club_period_report(uuid, date, date) to authenticated;

-- 7. prototype hooks into the existing cancellation and move functions (the real change would edit them in a migration)
do $$
declare d text;
begin
  d := pg_get_functiondef('club_cancel_booking(uuid,boolean)'::regprocedure);
  d := replace(d, 'update bookings set status = ''cancelled'', cancelled_at = now() where id = p_booking;',
                  'update bookings set status = ''cancelled'', cancelled_at = now(), cancelled_cause = case when p_club_caused then ''club'' else ''player'' end where id = p_booking;');
  if position('cancelled_cause' in d) = 0 then raise exception 'club_cancel_booking hook not applied'; end if;
  execute d;
  d := pg_get_functiondef('cancel_booking(uuid,boolean)'::regprocedure);
  d := replace(d, 'update bookings set status = ''cancelled'', cancelled_at = now() where id = p_booking;',
                  'update bookings set status = ''cancelled'', cancelled_at = now(), cancelled_cause = ''player'' where id = p_booking;');
  if position('cancelled_cause' in d) = 0 then raise exception 'cancel_booking hook not applied'; end if;
  execute d;
end $$;

-- ---------------------------------------------------------------- privileges (C5 audit, 10 Dec)
-- A new function is executable by PUBLIC (so by anon) unless revoked. record_price_change had no caller check (it is
-- called by the move): anyone could have changed what a booking owes. Internal helpers: no client role at all.
revoke all on function open_cash_session(uuid, bigint), record_reception_payment(uuid, bigint, text, uuid),
  void_reception_payment(bigint, text, uuid), owner_money_entry(uuid, text, bigint, text, text, uuid),
  close_cash_session(uuid, bigint, text), club_period_report(uuid, date, date), cents(numeric) from public, anon;
revoke all on function desk_method(text), club_policy_int(text) from public, anon, authenticated;
grant execute on function cents(numeric) to authenticated;
revoke all on function record_price_change(uuid, numeric, numeric), club_ledger_immutable() from public, anon, authenticated;
