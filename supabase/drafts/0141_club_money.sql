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
-- S2 (review 10 Dec): existing cancellations get a cause only where the data proves it; the rest stay NULL, which
-- booking_money treats as "not recorded: never debt". Proof: a MatchSlot-fault decision (platform), or an online
-- payment the club-caused cancellation sent to refund_due with that note (club). Nothing else is guessed.
update bookings b set cancelled_cause = 'platform'
 where b.status = 'cancelled' and b.cancelled_cause is null and exists (select 1 from platform_fault_cancellations f where f.booking_id = b.id);
update bookings b set cancelled_cause = 'club'
 where b.status = 'cancelled' and b.cancelled_cause is null
   and exists (select 1 from payments p where p.booking_id = b.id and p.note = 'club-caused cancellation');

-- Review 10 Dec (S2b): the financial decision about a cancellation is taken WHEN it is cancelled and kept: true = a
-- late cancellation by the player (owed, RM6), false = not owed. A later change of the club's cut-off, or of the
-- booking's snapshot, cannot turn an old cancellation into debt or forgive it. NULL = no decision recorded
-- (cancellations before 0141): never debt (S2).
alter table bookings add column if not exists cancel_owes boolean;
create or replace function booking_cancel_decision() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and (tg_op = 'INSERT' or old.status is distinct from 'cancelled') then
    new.cancel_owes := new.cancelled_cause = 'player' and new.cancelled_at is not null
      and new.cancelled_at >= new.start_at - make_interval(hours =>
            least(new.cancel_cutoff_hours, (select cancel_cutoff_hours from clubs where id = new.club_id)));
    new.cancel_owes := coalesce(new.cancel_owes, false);
  elsif tg_op = 'UPDATE' and old.status = 'cancelled' and new.status = 'cancelled' then
    new.cancel_owes := old.cancel_owes;                     -- decided once; never recomputed while it stays cancelled
  elsif new.status is distinct from 'cancelled' then
    new.cancel_owes := null;                                -- not cancelled (again): no cancellation decision
  end if;
  return new;
end $$;
revoke all on function booking_cancel_decision() from public, anon, authenticated;
drop trigger if exists booking_cancel_decision on bookings;
create trigger booking_cancel_decision before insert or update on bookings for each row execute function booking_cancel_decision();

-- 2. cash drawer sessions (RM9): one open session per person per club
create table if not exists cash_sessions (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs(id),
  opened_by uuid not null, opened_at timestamptz not null default now(),
  float_cents bigint not null check (float_cents >= 0),
  closed_at timestamptz, counted_cents bigint, expected_cents bigint, difference_note text,
  -- Paul's D1 (12 Dec): who closed the drawer, and how. opened_by stays the cashier (attribution never moves);
  -- closed_by is the person who counted and closed it; 'owner' = the owner's audited emergency closure of someone
  -- else's drawer (a revoked or unavailable cashier), always with a reason code
  closed_by uuid, close_kind text, close_reason text, close_request uuid unique,
  check ((closed_at is null) = (counted_cents is null)),
  check (close_kind is null or (close_kind in ('cashier', 'owner') and closed_at is not null)),
  check ((coalesce(close_kind, '') = 'owner') = (close_reason is not null)),
  check (close_reason is null or close_reason in ('access_revoked', 'cashier_unavailable', 'left_open_at_end_of_day', 'other'))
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
-- Append-only. WS2 (review of #435, round 2): the ONE change ever allowed is a privacy redaction of the free-text reason
-- (a person's name can be in it), by the privacy functions of 0145/0151 only (they set a transaction-local flag; no
-- signed-in role has UPDATE on this table at all), to exactly '[removed on request]', every other column unchanged:
-- amount, kind, method, timestamps, who recorded it, the request id, the reversal links and the drawer stay. No delete.
create or replace function club_ledger_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and current_setting('club090.privacy_redaction', true) = 'on'
     and old.reason is not null and new.reason = '[removed on request]'
     and (to_jsonb(new) - 'reason') = (to_jsonb(old) - 'reason') then
    return new;
  end if;
  raise exception 'ledger_append_only';
end $$;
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
             -- review 10 Dec (S2): a cancellation whose cause was never recorded (every one before this draft, and any path
             -- that forgets it) is never debt. Before 0141 only an online payment's note could say the club caused it, so
             -- a club-caused cancellation inside the cut-off would otherwise become the customer's debt.
             when b.status = 'cancelled' and b.cancelled_cause is null then false
             -- S2b: the decision recorded when it was cancelled (the cut-off then, never the club's current one)
             when b.status = 'cancelled' then coalesce(b.cancel_owes, false)                                                 -- RM6
             else true                                                                                                          -- confirmed, no-show (RM7)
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

-- 4b. the business rules (DECISIONS.md), as settings with their decided or draft value, in ONE place:
-- app_settings key 'club090.<name>'; changing one needs no code change and is visible in the permission tests.
-- manager_money_days: D-M1, decided by Paul on 11 Dec: 93 club days, the same window as owners (reading only: the
-- owner-only corrections, refunds handed back, waivers and adjustments stay rank 3, owner_money_entry).
create or replace function club_policy_int(p_name text) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select value::int from app_settings where key = 'club090.' || p_name and value ~ '^[0-9]+$'),
                  case p_name when 'manager_money_days' then 93 end)
$$;

-- 4c. WS3 (review of #435, round 2): THE financial visibility rule, in one place. Every read of the club's internal
-- money (overview money, the day's money, a booking's ledger, a customer's money history, staff close, the money report
-- and its totals, the CSV) asks this function for each club day it would show. A club day d is visible to the caller:
--   owner of the club (member rank 3)            : any day (each read bounds its own period to 93 days)
--   manager or receptionist (member rank 2 or 1) : d ≥ the club's today − (manager_money_days − 1)   (D-M1: the last
--                                                  93 club days; never more, whatever the setting says)
--   anyone else (an admin by status, a former member, another club's staff, a player): never (OD-3)
-- Aggregates (report, totals, overview money) additionally need rank 2; a receptionist's staff close is today only;
-- those role rules stay in the reads. The booking's agreed price (desk lists, Find) is booking terms, not money history.
create or replace function club_money_day_visible(p_club uuid, p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and p_club is not null and p_day is not null and
         case rank_of((select role from club_staff where club_id = p_club and profile_id = auth.uid()))
           when 3 then true
           when 2 then p_day >= (now() at time zone (select timezone from clubs where id = p_club))::date
                                - (least(greatest(club_policy_int('manager_money_days'), 1), 93) - 1)
           when 1 then p_day >= (now() at time zone (select timezone from clubs where id = p_club))::date
                                - (least(greatest(club_policy_int('manager_money_days'), 1), 93) - 1)
           else false end
$$;
revoke all on function club_money_day_visible(uuid, date) from public, anon, authenticated;   -- internal: definer reads only

-- 5. desk operations
create or replace function open_cash_session(p_club uuid, p_float_cents bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  perform require_club_member_rank(p_club, 1);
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

-- Review 10 Dec (cross-device payments): a request id stops one device recording the same TAP twice, but two devices
-- (or the website and the app) that both saw "40 owed" could each record the same physical payment under their own
-- ids. So the caller also sends what the screen showed as still owed (p_seen_outstanding_cents, required): if the
-- booking's amount owed is no longer that (another desk recorded a payment, a waiver, a price change), the payment is
-- refused with payment_changed_elsewhere and nothing is written; the desk sees the new amount and decides again. A
-- replay of the same request is answered before this check (its first call changed the amount).
-- Review 10 Dec (round 4): the amount alone can match two different histories (a payment then its void; a payment and
-- a dearer move). So the screen also sends the booking's LEDGER REVISION it showed (club_money_day.ledger_rev: the
-- number of ledger entries for the booking; the ledger is append-only, so every money event raises it). Both must
-- still be what the screen showed. Both are required; a replay is answered before either is checked.
drop function if exists record_reception_payment(uuid, bigint, text, uuid);
drop function if exists record_reception_payment(uuid, bigint, text, uuid, bigint);
create or replace function record_reception_payment(p_booking uuid, p_amount_cents bigint, p_method text, p_request uuid,
                                                    p_seen_outstanding_cents bigint default null, p_seen_ledger_rev int default null)
returns table (entry_id bigint, outstanding_cents bigint, replayed boolean)
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; m record; s uuid; e club_ledger%rowtype; v_method text := desk_method(p_method);
begin
  if p_request is null then raise exception 'request_required'; end if;
  select * into b from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  perform require_club_member_rank(b.club_id, 1);                                     -- rechecked on every call (§13 role revoked)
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
  if p_seen_outstanding_cents is null or p_seen_ledger_rev is null then raise exception 'seen_required'; end if;
  select * into m from booking_money(p_booking);
  if m.paid_online then raise exception 'paid_online'; end if;
  if m.outstanding_cents <> p_seen_outstanding_cents                                                        -- under the booking lock
     or (select count(*) from club_ledger where booking_id = p_booking) <> p_seen_ledger_rev then
    raise exception 'payment_changed_elsewhere';
  end if;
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
  perform require_club_member_rank(e.club_id, 1);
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
-- S3 (review 10 Dec): where the cash of an owner's cash refund comes from is a business rule NOT yet decided (RM11 in
-- DECISIONS.md), so it is a setting, club090.cash_refund_source:
--   'outside_drawers' (draft value = the behaviour before this review): the refund names no drawer and no drawer's
--      expected total changes. If the cash is in fact handed over from a reception drawer, that drawer closes short
--      and its difference needs a note (RM9).
--   'drawer': a cash refund must name the open drawer the cash leaves (p_session, any open drawer at that club); that
--      drawer's expected total goes down by the refund, so it closes even. The drawer is held FOR SHARE in the same
--      lock order as a payment (entry → booking → drawer) and re-checked open, so a refund can never land in a closed
--      drawer (money_races R2 pattern, refund_drawer.sh).
-- A card refund never names a drawer. The drawer named is part of the request's identity (replays).
drop function if exists owner_money_entry(uuid, text, bigint, text, text, uuid, uuid);
create or replace function owner_money_entry(p_booking uuid, p_kind text, p_amount_cents bigint, p_method text, p_reason text, p_request uuid,
                                             p_session uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; m record; x club_ledger%rowtype; v bigint; s cash_sessions%rowtype;
        v_method text := case when p_kind = 'refund' then coalesce(desk_method(p_method), case when p_method is null then 'cash' end) end;
        v_source text;
begin
  if p_request is null then raise exception 'request_required'; end if;    -- R4
  select * into b from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  perform require_club_member_rank(b.club_id, 3);
  if p_kind not in ('refund', 'waiver', 'adjustment') then raise exception 'bad_kind'; end if;
  if p_kind = 'refund' and v_method is null then raise exception 'bad_method'; end if;
  if p_kind <> 'refund' and p_method is not null then raise exception 'bad_method'; end if;   -- only a refund moves money
  if p_session is not null and v_method is distinct from 'cash' then raise exception 'bad_session'; end if;   -- only cash is in a drawer
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if p_amount_cents is null or p_amount_cents = 0 or (p_kind <> 'adjustment' and p_amount_cents < 0) then raise exception 'bad_amount'; end if;
  perform 1 from bookings where id = p_booking for update;
  -- 0141b + R4 (review 10 Dec): the same entry sent again: its first answer. The identity is the whole request:
  -- booking, kind, amount, method, reason, drawer and author. The same id for anything else: request_conflict.
  select * into x from club_ledger where club_id = b.club_id and request_id = p_request;
  if found then
    if x.booking_id is distinct from p_booking or x.kind <> p_kind or x.amount_cents <> p_amount_cents
       or x.method is distinct from v_method or x.reason is distinct from btrim(p_reason) or x.recorded_by <> auth.uid()
       or x.session_id is distinct from p_session then
      raise exception 'request_conflict';
    end if;
    return x.id;
  end if;
  -- S3: the rule in force for a NEW cash refund (a replay above keeps its first answer whatever the setting now says)
  if v_method = 'cash' then
    v_source := coalesce((select value from app_settings where key = 'club090.cash_refund_source'), 'outside_drawers');
    if v_source = 'drawer' and p_session is null then raise exception 'session_required'; end if;
    if v_source <> 'drawer' and p_session is not null then raise exception 'refund_outside_drawers'; end if;
  end if;
  select * into m from booking_money(p_booking);
  if p_kind = 'refund' and p_amount_cents > m.refund_due_cents then raise exception 'more_than_refund_due'; end if;
  if p_kind = 'waiver' and p_amount_cents > m.outstanding_cents then raise exception 'more_than_owed'; end if;
  if p_session is not null then   -- lock order: entry → booking (above) → drawer; FOR SHARE, then re-checked open
    select * into s from cash_sessions where id = p_session for share;
    if not found or s.club_id <> b.club_id then raise exception 'not_found'; end if;
    if s.closed_at is not null then raise exception 'session_closed'; end if;
  end if;
  insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, reason, request_id, session_id)
  values (b.club_id, p_booking, p_kind, v_method, p_amount_cents, auth.uid(), btrim(p_reason), p_request, p_session)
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
  perform require_club_member_rank(s.club_id, 1);
  if s.closed_at is not null then raise exception 'session_closed'; end if;
  exp := s.float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger
                                     where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0);   -- S3
  if p_counted_cents is null or p_counted_cents < 0 then raise exception 'bad_amount'; end if;
  if p_counted_cents <> exp and coalesce(btrim(p_note), '') = '' then raise exception 'note_required'; end if;
  update cash_sessions set closed_at = now(), counted_cents = p_counted_cents, expected_cents = exp, difference_note = nullif(btrim(p_note), ''),
                           closed_by = auth.uid(), close_kind = 'cashier' where id = s.id;
  return p_counted_cents - exp;
end $$;

-- Paul's D1 (12 Dec): revoking a member is never blocked by an open drawer. The OWNER closes a drawer left open by
-- someone else (a revoked, demoted or unavailable cashier) with the counted amount and a reason code; a difference
-- needs an explanation (D3). The cashier stays the drawer's cashier (opened_by, every ledger row's recorded_by);
-- closed_by, close_kind 'owner', close_reason and the time are recorded, and the access log names both. Lock: the
-- drawer FOR UPDATE, which waits for every payment, void or refund holding it FOR SHARE (the same order as the
-- cashier's own close), so the count includes everything that committed and nothing can enter the drawer afterwards.
create or replace function drawer_close_reason_codes() returns text[] language sql immutable as $$
  select array['access_revoked', 'cashier_unavailable', 'left_open_at_end_of_day', 'other'] $$;
create or replace function owner_close_cash_session(p_session uuid, p_counted_cents bigint, p_reason text, p_note text, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s cash_sessions%rowtype; exp bigint;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  select * into s from cash_sessions where id = p_session for update;
  if not found then raise exception 'not_found'; end if;
  if not club_member_can(s.club_id, 3) then raise exception 'forbidden'; end if;   -- the owner only; membership held FOR SHARE
  if s.close_request = p_request then                                                 -- the same request again: its answer
    return jsonb_build_object('session', s.id, 'expected_cents', s.expected_cents, 'counted_cents', s.counted_cents,
                              'difference_cents', s.counted_cents - s.expected_cents, 'replayed', true);
  end if;
  if s.closed_at is not null then raise exception 'session_closed'; end if;
  if s.opened_by = auth.uid() then raise exception 'use_own_close'; end if;          -- one's own drawer: the ordinary close
  if p_reason is null or not (p_reason = any (drawer_close_reason_codes())) then raise exception 'bad_close_reason'; end if;
  if p_counted_cents is null or p_counted_cents < 0 then raise exception 'bad_amount'; end if;
  exp := s.float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger
                                     where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0);
  if p_counted_cents <> exp and coalesce(btrim(p_note), '') = '' then raise exception 'note_required'; end if;
  if p_reason = 'other' and coalesce(btrim(p_note), '') = '' then raise exception 'note_required'; end if;
  update cash_sessions set closed_at = now(), counted_cents = p_counted_cents, expected_cents = exp, difference_note = nullif(btrim(p_note), ''),
                           closed_by = auth.uid(), close_kind = 'owner', close_reason = p_reason, close_request = p_request where id = s.id;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, ref, reason)
  values (auth.uid(), 'owner', s.club_id, s.opened_by, 'drawer_closed_by_owner', s.id, p_reason);
  return jsonb_build_object('session', s.id, 'expected_cents', exp, 'counted_cents', p_counted_cents, 'difference_cents', p_counted_cents - exp, 'replayed', false);
end $$;
revoke all on function owner_close_cash_session(uuid, bigint, text, text, uuid) from public, anon;
grant execute on function owner_close_cash_session(uuid, bigint, text, text, uuid) to authenticated;
revoke all on function drawer_close_reason_codes() from public, anon, authenticated;

-- D1: the owner's list of drawers still open at the club, whoever opened them (a revoked cashier's included), with
-- what each should hold. Owner only (money of other members).
create or replace function club_open_drawers(p_club uuid)
returns table (session_id uuid, opened_by uuid, name text, current_member boolean, opened_at timestamptz, float_cents bigint,
               cash_in_cents bigint, expected_cents bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_member_rank_at_least(p_club, 3) then raise exception 'forbidden'; end if;
  return query
  select s.id, s.opened_by, p.name, exists (select 1 from club_staff m where m.club_id = s.club_id and m.profile_id = s.opened_by),
         s.opened_at, s.float_cents, x.c, s.float_cents + x.c
    from cash_sessions s left join profiles p on p.id = s.opened_by
    cross join lateral (select coalesce(sum(case when l.kind = 'refund' then -l.amount_cents else l.amount_cents end), 0)::bigint c from club_ledger l
                         where l.session_id = s.id and l.method = 'cash' and l.kind in ('payment', 'void', 'refund')) x
   where s.club_id = p_club and s.closed_at is null
   order by s.opened_at;
end $$;
revoke all on function club_open_drawers(uuid) from public, anon;
grant execute on function club_open_drawers(uuid) to authenticated;

-- A closed drawer is a record: nothing changes it any more, except the privacy redaction of its note (the one
-- change club_redact_text makes, under the transaction's privacy flag)
create or replace function cash_sessions_closed_immutable() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.closed_at is null then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then raise exception 'drawer_closed_immutable'; end if;
  if current_setting('club090.privacy_redaction', true) = 'on' and new.difference_note = '[removed on request]'
     and (to_jsonb(new) - 'difference_note') = (to_jsonb(old) - 'difference_note') then return new; end if;
  raise exception 'drawer_closed_immutable';
end $$;
revoke all on function cash_sessions_closed_immutable() from public, anon, authenticated;
drop trigger if exists cash_sessions_closed_immutable on cash_sessions;
create trigger cash_sessions_closed_immutable before update or delete on cash_sessions for each row execute function cash_sessions_closed_immutable();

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
-- Campaign IV (WS17): the report finds a period's bookings by start OR by creation; with this index next to
-- bookings_club_start_idx the planner combines both (a bitmap OR) instead of reading every booking of every club.
create index if not exists bookings_club_created_idx on bookings (club_id, created_at);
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
  -- its length is the setting manager_money_days (D-M1, decided 11 Dec: 93, reading only)
  -- OD-3 (decided 11 Dec): members only; a platform admin reads platform money elsewhere (payments_summary, club_balances)
  -- WS3: the one visibility rule (club_money_day_visible); the report is an aggregate: managers and owners only
  if r < 2 then raise exception 'forbidden'; end if;
  if not club_money_day_visible(p_club, p_from) then raise exception 'outside_money_window'; end if;
  if p_to < p_from or p_to - p_from > 92 then raise exception 'bad_range'; end if;
  -- Campaign IV (WS17): set-based. Each booking, ledger row and payment is given its CLUB day once (local date in the
  -- club's zone: t in [t0, t1) of a day exactly when (t at time zone tz)::date is that day), then grouped by day; the
  -- first version scanned every booking once per day and column (93 days × ~20 columns), 2.1–2.6 s at 7,500 bookings.
  -- Same answers, proved row for row against the first version (perf_scale.sh R-checks, finance_report.sh).
  return query
  with days as (select g::date as dy, (g::date::timestamp at time zone tz) t0, ((g::date + 1)::timestamp at time zone tz) t1 from generate_series(p_from, p_to, interval '1 day') g),
  span as (select min(t0) t0, max(t1) t1 from days),
  bk as (select b.id, b.status, m.gross_cents, m.outstanding_cents ow,
                (b.start_at at time zone tz)::date sd, (b.created_at at time zone tz)::date cd,
                (b.status = 'confirmed' and b.end_at <= now()) as played,
                (b.status = 'confirmed' and b.end_at > now()) as upcoming,
                (b.status = 'cancelled' and m.owes) as late_cancel
           from bookings b, span cross join lateral booking_money(b.id) m
          where b.club_id = p_club and ((b.start_at >= span.t0 and b.start_at < span.t1) or (b.created_at >= span.t0 and b.created_at < span.t1))),
  made as (select cd dy, count(*) filter (where status <> 'expired')::int n from bk group by cd),
  st as (select sd dy,
                count(*) filter (where played)::int played, count(*) filter (where upcoming)::int upcoming,
                count(*) filter (where status = 'no_show')::int no_shows, count(*) filter (where status = 'cancelled')::int cancelled,
                count(*) filter (where late_cancel)::int late_cancel,
                coalesce(sum(gross_cents) filter (where upcoming), 0)::bigint reserved,
                coalesce(sum(gross_cents) filter (where played or status = 'no_show' or late_cancel), 0)::bigint earned,
                coalesce(sum(ow) filter (where played or status = 'no_show' or late_cancel), 0)::bigint outstanding
           from bk group by sd),
  lgd as (select (l.recorded_at at time zone tz)::date dy,
                 coalesce(sum(l.amount_cents) filter (where l.kind in ('payment', 'void') and l.method = 'cash'), 0)::bigint cash,
                 coalesce(sum(l.amount_cents) filter (where l.kind in ('payment', 'void') and l.method = 'card'), 0)::bigint card,
                 coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0)::bigint refunds,
                 coalesce(sum(l.amount_cents) filter (where l.kind = 'waiver'), 0)::bigint waived,
                 coalesce(sum(l.amount_cents) filter (where l.kind = 'adjustment'), 0)::bigint adjusted
            from club_ledger l, span where l.club_id = p_club and l.recorded_at >= span.t0 and l.recorded_at < span.t1 group by 1),
  paid as (select (p.paid_at at time zone tz)::date dy,
                  coalesce(sum(cents(p.amount_usd)) filter (where coalesce(p.kind, 'court_and_fee') = 'court_and_fee' and p.collected), 0)::bigint online,
                  coalesce(sum(cents(p.fee_usd)) filter (where p.collected), 0)::bigint fee
             from payments p, span where p.club_id = p_club and p.paid_at >= span.t0 and p.paid_at < span.t1 group by 1),
  refd as (select (p.refunded_at at time zone tz)::date dy, coalesce(sum(cents(p.total_usd)), 0)::bigint refunded
             from payments p, span where p.club_id = p_club and p.refunded_at >= span.t0 and p.refunded_at < span.t1 group by 1),
  po as (select o.paid_at dy, coalesce(sum(cents(o.amount_usd)), 0)::bigint amount from club_payouts o
          where o.club_id = p_club and o.paid_at between p_from and p_to group by 1)
  select d.dy,
    coalesce(made.n, 0), coalesce(st.played, 0), coalesce(st.upcoming, 0), coalesce(st.no_shows, 0), coalesce(st.cancelled, 0),
    coalesce(st.late_cancel, 0), coalesce(st.reserved, 0), coalesce(st.earned, 0),
    coalesce(lgd.cash, 0), coalesce(lgd.card, 0), coalesce(paid.online, 0), coalesce(paid.fee, 0),
    coalesce(lgd.refunds, 0), coalesce(refd.refunded, 0), coalesce(lgd.waived, 0), coalesce(lgd.adjusted, 0),
    coalesce(st.outstanding, 0), coalesce(po.amount, 0)
  from days d left join made on made.dy = d.dy left join st on st.dy = d.dy left join lgd on lgd.dy = d.dy
       left join paid on paid.dy = d.dy left join refd on refd.dy = d.dy left join po on po.dy = d.dy
  order by d.dy;
end $$;

-- Aux (10 Dec): the period's totals from the database, so the website and the app never add rows up differently. The
-- same columns summed over the days of club_period_report, with the same permission (it calls the report as the
-- caller: a manager outside their window is refused here too).
create or replace function club_period_totals(p_club uuid, p_from date, p_to date)
returns table (from_day date, to_day date, days int,
  bookings_made int, bookings_played int, bookings_upcoming int, no_shows int, cancelled int, late_cancellations int,
  reserved_future_cents bigint, earned_cents bigint,
  cash_received_cents bigint, card_received_cents bigint, online_received_cents bigint, platform_fee_cents bigint,
  refunds_at_club_cents bigint, refunds_online_cents bigint,
  waived_cents bigint, adjustments_cents bigint, outstanding_cents bigint, settled_cents bigint)
language sql stable security invoker set search_path = public as $$
  select p_from, p_to, count(*)::int,
         sum(r.bookings_made)::int, sum(r.bookings_played)::int, sum(r.bookings_upcoming)::int, sum(r.no_shows)::int,
         sum(r.cancelled)::int, sum(r.late_cancellations)::int,
         sum(r.reserved_future_cents)::bigint, sum(r.earned_cents)::bigint,
         sum(r.cash_received_cents)::bigint, sum(r.card_received_cents)::bigint, sum(r.online_received_cents)::bigint,
         sum(r.platform_fee_cents)::bigint, sum(r.refunds_at_club_cents)::bigint, sum(r.refunds_online_cents)::bigint,
         sum(r.waived_cents)::bigint, sum(r.adjustments_cents)::bigint, sum(r.outstanding_cents)::bigint, sum(r.settled_cents)::bigint
    from club_period_report(p_club, p_from, p_to) r
$$;
revoke all on function club_period_totals(uuid, date, date) from public, anon;
grant execute on function club_period_totals(uuid, date, date) to authenticated;

grant execute on function open_cash_session(uuid, bigint), record_reception_payment(uuid, bigint, text, uuid, bigint, int), void_reception_payment(bigint, text, uuid),
  owner_money_entry(uuid, text, bigint, text, text, uuid, uuid), close_cash_session(uuid, bigint, text), club_period_report(uuid, date, date) to authenticated;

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
  -- S2: the other two paths that cancel bookings
  d := pg_get_functiondef('admin_platform_fault'::regproc);
  d := replace(d, 'update bookings set status = ''cancelled'', cancelled_at = now() where id = p_booking;',
                  'update bookings set status = ''cancelled'', cancelled_at = now(), cancelled_cause = ''platform'' where id = p_booking;');
  if position('cancelled_cause' in d) = 0 then raise exception 'admin_platform_fault hook not applied'; end if;
  execute d;
  d := pg_get_functiondef('delete_account_data'::regproc);
  d := replace(d, 'update bookings set status = ''cancelled'', cancelled_at = now() where id = r.id;',
                  'update bookings set status = ''cancelled'', cancelled_at = now(), cancelled_cause = ''account_deleted'' where id = r.id;');
  if position('cancelled_cause' in d) = 0 then raise exception 'delete_account_data hook not applied'; end if;
  execute d;
end $$;
-- S2: no function may cancel a booking without saying why (a new one would silently create "not recorded" rows)
do $$
declare bad text;
begin
  select string_agg(p.proname, ', ') into bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
   where p.prokind = 'f' and pg_get_functiondef(p.oid) ~* 'update\s+bookings[^;]*status\s*=\s*''cancelled'''
     and pg_get_functiondef(p.oid) !~ 'cancelled_cause';
  if bad is not null then raise exception 'cancels a booking without a cause: %', bad; end if;
end $$;

-- ---------------------------------------------------------------- privileges (C5 audit, 10 Dec)
-- A new function is executable by PUBLIC (so by anon) unless revoked. record_price_change had no caller check (it is
-- called by the move): anyone could have changed what a booking owes. Internal helpers: no client role at all.
revoke all on function open_cash_session(uuid, bigint), record_reception_payment(uuid, bigint, text, uuid, bigint, int),
  void_reception_payment(bigint, text, uuid), owner_money_entry(uuid, text, bigint, text, text, uuid, uuid),
  close_cash_session(uuid, bigint, text), club_period_report(uuid, date, date), cents(numeric) from public, anon;
revoke all on function desk_method(text), club_policy_int(text) from public, anon, authenticated;
grant execute on function cents(numeric) to authenticated;
revoke all on function record_price_change(uuid, numeric, numeric), club_ledger_immutable() from public, anon, authenticated;

-- (11 Dec, WS23) every money write above gates with require_club_member_rank: members only, never a platform admin.

-- The booking's money figures as one comparable value (11 Dec, WS15): defined ONCE here, next to booking_money, for every
-- operation that must prove it moved no money (0146 late arrival, 0148 shortening). It used to be defined identically
-- in both of those drafts; a later copy could have silently replaced an earlier rule. Internal: no client EXECUTE.
create or replace function booking_money_figures(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(m) - 'status' - 'booking_id' - 'club_id' from booking_money(p_booking) m
$$;
revoke all on function booking_money_figures(uuid) from public, anon, authenticated;

-- Payouts (decided 11 Dec): a platform-to-club payout is MatchSlot's own responsibility, not a club ledger correction.
-- The infrastructure (club_payouts, record_club_payout, club_balances) stays; recording a payout is OFF for the initial
-- pilot while online payments are off: a signed-in write is refused until app_settings club090.payout_recording is
-- exactly 'on' (its own later authorization). Server work (no signed-in caller) is not affected.
create or replace function club_payouts_switch() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce((select value from app_settings where key = 'club090.payout_recording'), 'off') <> 'on' then
    raise exception 'payouts_disabled';
  end if;
  return new;
end $$;
revoke all on function club_payouts_switch() from public, anon, authenticated;
drop trigger if exists club_payouts_switch on club_payouts;
create trigger club_payouts_switch before insert on club_payouts for each row execute function club_payouts_switch();
