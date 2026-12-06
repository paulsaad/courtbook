-- 0125 M1 EXPAND (PR #292 §8.1, stage E; contract docs/notifications/CONTRACT-080.md §1).
-- Security defect M1: the app's personal screens read `bookings` / `payments` directly, and the table policies let club
-- staff and admins read every booking of their clubs, so the app's player screens showed other players' bookings to
-- staff and admins. The fix is server-side and staged:
--   E (this file)  ADDS functions only. No policy, grant or existing function changes. The current website, OTA 1,
--                  OTA 2 and the installed builds behave exactly as before.
--   S (website)    the staff and admin pages switch from table reads to the L1 functions below.
--   R (0126)       cancel_booking becomes owner-only and the table read policies are narrowed to the owner.
-- Undo of E (only while S is not deployed): supabase/rollback/0125_down.sql.
--
-- L4: owner-only reads for the app's personal screens. "Own" = player_id = auth.uid(), never widened for staff or
--     admins. Anonymous callers: not_authenticated.
-- L1: the staff calendar's and the admin fault tool's reads, and the club cancellation, as functions with the SAME
--     visibility as today's policies (is_staff_of: that club's staff or an admin). They exist so that R can remove the
--     staff/admin branch from the TABLE policies without breaking the desk. Narrowing them by role is PR #287, not M1.

-- ------------------------------------------------------------------------------------------------ L4: player, own only
create or replace function my_booking(p_booking uuid)
returns table (id uuid, club_id uuid, status text, start_at timestamptz, end_at timestamptz, hold_expires_at timestamptz,
               price_usd numeric, fee_usd numeric, club_name text, club_slug text, club_timezone text,
               club_cancel_cutoff_hours int, club_location_url text, club_payment_mode text, club_lat numeric,
               club_lng numeric, court_name text, court_sport text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.club_id, b.status::text, b.start_at, b.end_at, b.hold_expires_at, b.price_usd, b.fee_usd,
           c.name, c.slug, c.timezone, c.cancel_cutoff_hours, c.location_url, c.payment_mode, c.lat, c.lng,
           ct.name, ct.sport::text
      from bookings b
      join clubs c on c.id = b.club_id
      left join courts ct on ct.id = b.court_id
     where b.id = p_booking and b.player_id = auth.uid();
end $$;

create or replace function my_postable_bookings()
returns table (id uuid, club_id uuid, start_at timestamptz, end_at timestamptz, club_name text, club_timezone text,
               court_name text, court_sport text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.club_id, b.start_at, b.end_at, c.name, c.timezone, ct.name, ct.sport::text
      from bookings b
      join clubs c on c.id = b.club_id
      left join courts ct on ct.id = b.court_id
     where b.player_id = auth.uid() and b.status = 'confirmed' and b.start_at > now()
     order by b.start_at;
end $$;

create or replace function my_booking_payment(p_booking uuid)
returns table (id uuid, status text, total_usd numeric, kind text, provider text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select p.id, p.status::text, p.total_usd, p.kind, p.provider
      from payments p
      join bookings b on b.id = p.booking_id
     where b.id = p_booking and b.player_id = auth.uid();
end $$;

create or replace function my_bookings_money(p_ids uuid[])
returns table (id uuid, price_usd numeric, fee_usd numeric, cancel_cutoff_hours int, payment_kind text,
               payment_status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_ids is null or cardinality(p_ids) > 200 then raise exception 'bad_input'; end if;
  return query
    select b.id, b.price_usd, b.fee_usd, c.cancel_cutoff_hours, p.kind, p.status::text
      from bookings b
      join clubs c on c.id = b.club_id
      left join payments p on p.booking_id = b.id
     where b.id = any(p_ids) and b.player_id = auth.uid();
end $$;

create or replace function my_booking_by_token(p_token uuid)
returns table (id uuid, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.status::text from bookings b where b.client_token = p_token and b.player_id = auth.uid();
end $$;

-- ------------------------------------------------------------------------- L1: staff calendar (that club's staff or admin)
-- The day / one-court-week read: the columns of STAFF_BOOKING_COLUMNS (src/lib/types.ts) plus cancelled_at, for the
-- active bookings (confirmed, or a hold not yet expired), exactly what the desk reads today.
create or replace function desk_bookings(p_club uuid, p_from timestamptz, p_to timestamptz, p_court uuid default null)
returns table (id uuid, court_id uuid, player_id uuid, guest_name text, guest_phone text, start_at timestamptz,
               end_at timestamptz, status text, source text, credit_tx_id uuid, price_usd numeric, fee_usd numeric,
               hold_expires_at timestamptz, cancelled_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_club is null or not is_staff_of(p_club) then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '8 days' then
    raise exception 'bad_input';
  end if;
  return query
    select b.id, b.court_id, b.player_id, b.guest_name, b.guest_phone, b.start_at, b.end_at, b.status::text,
           b.source::text, b.credit_tx_id, b.price_usd, b.fee_usd, b.hold_expires_at, b.cancelled_at
      from bookings b
     where b.club_id = p_club and b.court_id is not null and (p_court is null or b.court_id = p_court)
       and b.start_at < p_to and b.end_at > p_from
       and (b.status = 'confirmed' or (b.status = 'pending' and b.hold_expires_at > now()))
     order by b.start_at;
end $$;

-- The List view's cancelled rows (F3): the name only, never phone, price or payment, as the desk reads them today.
create or replace function desk_cancelled_bookings(p_club uuid, p_from timestamptz, p_to timestamptz)
returns table (id uuid, court_id uuid, guest_name text, start_at timestamptz, end_at timestamptz, cancelled_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_club is null or not is_staff_of(p_club) then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '8 days' then raise exception 'bad_input'; end if;
  return query
    select b.id, b.court_id, b.guest_name, b.start_at, b.end_at, b.cancelled_at
      from bookings b
     where b.club_id = p_club and b.court_id is not null and b.status = 'cancelled'
       and b.start_at < p_to and b.end_at > p_from
     order by b.start_at;
end $$;

-- The All-courts week (I-2c): when each court is taken, nothing about who (no id, name, phone or price).
create or replace function desk_occupancy(p_club uuid, p_from timestamptz, p_to timestamptz, p_courts uuid[])
returns table (court_id uuid, start_at timestamptz, end_at timestamptz, status text, hold_expires_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_club is null or not is_staff_of(p_club) then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '8 days'
     or p_courts is null or cardinality(p_courts) > 100 then
    raise exception 'bad_input';
  end if;
  return query
    select b.court_id, b.start_at, b.end_at, b.status::text, b.hold_expires_at
      from bookings b
     where b.club_id = p_club and b.court_id = any(p_courts)
       and b.start_at < p_to and b.end_at > p_from
       and (b.status = 'confirmed' or (b.status = 'pending' and b.hold_expires_at > now()));
end $$;

-- One booking for the desk, by id: no row unless the caller is staff of its club (or an admin), as the policy answers today.
create or replace function desk_booking(p_booking uuid)
returns table (id uuid, court_id uuid, player_id uuid, guest_name text, guest_phone text, start_at timestamptz,
               end_at timestamptz, status text, source text, credit_tx_id uuid, price_usd numeric, fee_usd numeric,
               hold_expires_at timestamptz, cancelled_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.court_id, b.player_id, b.guest_name, b.guest_phone, b.start_at, b.end_at, b.status::text,
           b.source::text, b.credit_tx_id, b.price_usd, b.fee_usd, b.hold_expires_at, b.cancelled_at
      from bookings b
     where b.id = p_booking and is_staff_of(b.club_id);
end $$;

-- The desk's "did my walk-in land?" check (src/app/staff/[slug]/landed.ts): true / false, never another club's.
create or replace function desk_walk_in_landed(p_court uuid, p_start timestamptz, p_end timestamptz, p_guest_name text)
returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return exists (
    select 1 from bookings b
     where b.court_id = p_court and b.start_at = p_start and b.end_at = p_end and b.status = 'confirmed'
       and b.source = 'staff' and b.guest_name = btrim(p_guest_name) and is_staff_of(b.club_id));
end $$;

-- The desk's payment states (src/lib/staffPayments.ts): only payments of clubs the caller staffs.
create or replace function desk_payment_states(p_bookings uuid[])
returns table (booking_id uuid, status text, kind text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_bookings is null or cardinality(p_bookings) > 500 then raise exception 'bad_input'; end if;
  return query
    select p.booking_id, p.status::text, p.kind from payments p
     where p.booking_id = any(p_bookings) and is_staff_of(p.club_id);
end $$;

-- ------------------------------------------------------------------------------------------- L1: admin fault lookup
-- The shape of PlatformFault's former embedded select (src/lib/platformFault.ts FaultBooking). Admins only.
create or replace function admin_booking_summary(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_admin() then raise exception 'forbidden'; end if;
  select jsonb_build_object(
           'id', b.id, 'status', b.status, 'start_at', b.start_at, 'end_at', b.end_at, 'fee_usd', b.fee_usd,
           'clubs', (select jsonb_build_object('name', c.name, 'timezone', c.timezone) from clubs c where c.id = b.club_id),
           'courts', (select jsonb_build_object('name', ct.name) from courts ct where ct.id = b.court_id),
           'payments', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'kind', p.kind, 'status', p.status,
                      'fee_charges', coalesce((select jsonb_agg(jsonb_build_object('amount', f.amount, 'currency', f.currency,
                                                                                   'disposition', f.disposition))
                                                 from fee_charges f where f.payment_id = p.id), '[]'::jsonb)))
               from payments p where p.booking_id = b.id), '[]'::jsonb))
    into r
    from bookings b where b.id = p_booking;
  return r;   -- null: no booking has that id
end $$;

-- ----------------------------------------------------------------------------- L1: cancellation by the club's desk
-- The staff path of cancel_booking (0105), unchanged in rules and money, for staff of the booking's club (or an admin)
-- only. After R, cancel_booking keeps only the player's own path.
create or replace function club_cancel_booking(p_booking uuid, p_club_caused boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_court uuid; v_club uuid;
  b bookings%rowtype;
  cutoff int;
  refund boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select court_id, club_id into v_court, v_club from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  if not is_staff_of(v_club) then raise exception 'forbidden'; end if;     -- before any lock: refuse without waiting
  -- the lock order of cancel_booking: court -> booking -> payment
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p_booking for update;
  perform 1 from payments where booking_id = p_booking for update;

  if b.status not in ('confirmed', 'pending') then raise exception 'not_confirmed'; end if;
  if not is_staff_of(b.club_id) then raise exception 'forbidden'; end if;  -- re-checked under the lock
  if p_club_caused and b.player_id = auth.uid() then raise exception 'forbidden'; end if;

  perform settle_payment_on_cancel(p_booking, case when p_club_caused then 'club' else 'player' end);

  update bookings set status = 'cancelled', cancelled_at = now() where id = p_booking;

  select cancel_cutoff_hours into cutoff from clubs where id = b.club_id;
  refund := p_club_caused or b.start_at - make_interval(hours => cutoff) > now();
  if b.credit_tx_id is not null and refund then
    insert into credit_transactions (profile_id, delta, kind, booking_id, created_by)
    values (b.player_id, +1, 'refund', b.id, auth.uid());
  end if;
end $$;

-- ------------------------------------------------------------------------------------------------------------ grants
do $$
declare f text;
begin
  foreach f in array array[
    'my_booking(uuid)', 'my_postable_bookings()', 'my_booking_payment(uuid)', 'my_bookings_money(uuid[])',
    'my_booking_by_token(uuid)', 'desk_bookings(uuid,timestamptz,timestamptz,uuid)',
    'desk_cancelled_bookings(uuid,timestamptz,timestamptz)', 'desk_occupancy(uuid,timestamptz,timestamptz,uuid[])',
    'desk_booking(uuid)',
    'desk_walk_in_landed(uuid,timestamptz,timestamptz,text)', 'desk_payment_states(uuid[])',
    'admin_booking_summary(uuid)', 'club_cancel_booking(uuid,boolean)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
