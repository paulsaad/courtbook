-- 0133 (draft, 8 Dec; local only, applied nowhere remote): legacy booking clients — EXPAND step (campaign WS3).
--
-- Problem: 0130 added accepted-price booking (booking_quote → reserve_quoted). hold_slot and book_at_desk, which compute
-- the price again without checking what the player was shown, stayed callable by any signed-in player, so an old app
-- (0.7.x) or a hand-made request can book at a price the player never accepted, after enforcement was meant to be on.
--
-- This migration (expand):
--   * moves the reviewed bodies to hold_slot_core / book_at_desk_core: callable by NO client role (only by
--     reserve_quoted, which runs as the owner);
--   * makes the public hold_slot / book_at_desk a door with one rule: open only while app_settings 'legacy_booking' =
--     'allowed'. Absent or anything else: closed, 'update_required' (fail closed). This migration sets 'allowed', so
--     every existing staging install keeps working until the switch;
--   * reserve_quoted calls the cores, so accepted-price booking works whatever the switch says;
--   * a real (non-demo) club cannot be switched to online fees ('fee_online') while the door is open
--     ('legacy_booking_open'): commercial online payment cannot start before enforcement.
-- The SWITCH is a reviewed workflow step that sets 'legacy_booking' to 'refused' (docs/release/080-RELEASE-8DEC.md);
-- the RESTRICT step is 0136, which closes the door for good. Adoption figures never open or close it.
-- Not touched: staff walk-ins (staff_book_req / staff_book), cancellation, release, reads of existing bookings.
-- Same signatures, return types and grants for the public functions, so PostgREST and existing clients see no change
-- while the door is open.
--
-- 9 Dec (WS6 stress, 50,000 operations, 16 workers): the player row is taken FOR NO KEY UPDATE, not FOR UPDATE, by
-- hold_slot(_core), book_at_desk_core and start_payment_attempt. Two such calls still wait for each other (NO KEY UPDATE
-- conflicts with itself, with FOR UPDATE and with FOR SHARE), so everything they serialise per player stays serialised,
-- and the account closure (close_account_internal, delete_account_data: FOR UPDATE) still waits for them. What changes:
-- a foreign-key check on the player row (FOR KEY SHARE, taken implicitly by any insert or update that references the
-- profile, e.g. a notice written while a court is held) no longer waits for them. With FOR UPDATE, a path holding a
-- court and writing such a row waited for the player, while the player path held the player and waited for the court:
-- 40P01 between start_payment_attempt and the court-first paths (hold expiry, cancellations, moves), hundreds of times
-- at that load.

insert into app_settings (key, value) values ('legacy_booking', 'allowed') on conflict (key) do nothing;

create or replace function legacy_booking_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'legacy_booking'), '') = 'allowed'
$$;
revoke all on function legacy_booking_allowed() from public, anon, authenticated;

-- ------------------------------------------------------------------ the reviewed bodies (0132's hold_slot, 0093's book_at_desk)
create or replace function hold_slot_core(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid default null)
returns table (booking_id uuid, payment_id uuid, amount_usd numeric, fee_usd numeric, total_usd numeric,
               hold_expires_at timestamptz, already boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_player uuid := auth.uid();
  c clubs%rowtype;
  v_mins numeric;
  v_price numeric;
  v_booking uuid := gen_random_uuid();
  v_payment uuid := gen_random_uuid();
  v_exp timestamptz;
  v_courts uuid[];
  v_provider text := coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated');
  v_upcoming int;
  e bookings%rowtype;
begin
  if v_player is null then raise exception 'not_authenticated'; end if;
  if p_start <= now() then raise exception 'slot_in_past'; end if;

  -- club first, and held: the mode cannot flip while this hold is being created
  select * into c from clubs where id = p_club and active for share;
  if not found then raise exception 'club_not_found'; end if;
  if c.payment_mode = 'at_desk' then raise exception 'wrong_payment_mode'; end if;
  -- 0105: a real club never takes a simulated fee
  if c.payment_mode = 'fee_online' and v_provider = 'simulated' and not c.is_demo then raise exception 'payments_not_configured'; end if;
  if p_start > now() + make_interval(days => c.booking_window_days) then raise exception 'beyond_booking_window'; end if;
  if not exists (select 1 from courts where id = p_court and club_id = p_club and active) then raise exception 'court_not_found'; end if;

  v_mins := extract(epoch from (p_end - p_start)) / 60;
  if v_mins < c.min_booking_minutes or v_mins > c.max_booking_minutes or v_mins % c.slot_minutes <> 0 then
    raise exception 'bad_duration';
  end if;

  perform 1 from profiles where id = v_player for no key update;   -- 9 Dec: NO KEY UPDATE (see the note at the top)

  -- A retry of an attempt that already reached the database. The player row lock above serialises
  -- two calls with the same token, so the second always sees the first one's committed row here.
  if p_token is not null then
    select * into e from bookings where player_id = v_player and client_token = p_token;
    if found then
      if e.court_id is distinct from p_court or e.start_at <> p_start or e.end_at <> p_end then
        raise exception 'token_reused';
      end if;
      return query
        select e.id, p.id, p.amount_usd, p.fee_usd, p.total_usd, e.hold_expires_at, true
        from (select 1) one left join payments p on p.booking_id = e.id;
      return;
    end if;
  end if;

  -- 0132 (WS1 rule P): a hold that will need an online payment is refused while this player has another online payment
  -- whose outcome is not known (an attempt starting or open, or closed by CourtBook's own timeout before the provider
  -- answered), younger than the uncertainty window. Checked under the player row lock above, which
  -- start_payment_attempt takes too: two calls at the same moment cannot both pass. A retry of this token's own hold was
  -- answered above. Pay-at-club bookings ($0 fee, at_desk clubs through book_at_desk) and demo holds are never refused.
  if c.payment_mode = 'fee_online' and c.service_fee_usd > 0 and payment_state_for(v_player)->>'state' <> 'clear' then
    raise exception 'other_payment_unresolved';
  end if;

  select array_agg(court_id) || p_court into v_courts
  from bookings where player_id = v_player and status = 'pending' and court_id is not null;
  -- Refused HERE, holding the profile row and no court yet (0093, pilot; see its header)
  if deletion_requested(v_player) then raise exception 'account_closed'; end if;
  perform lock_courts(coalesce(v_courts, array[p_court]));

  perform 1 from bookings where player_id = v_player and status = 'pending' for update;
  update bookings set status = 'expired' where player_id = v_player and status = 'pending';
  update payments p set status = 'expired'
  from bookings b where p.booking_id = b.id and b.player_id = v_player and b.status = 'expired' and p.status = 'pending';

  perform expire_stale_holds(p_court);
  perform assert_valid_court_slot(p_club, p_court, p_start, p_end);
  v_price := quote_price(p_court, p_start, p_end);
  v_exp := now() + make_interval(mins => c.hold_minutes);

  if c.payment_mode = 'fee_online' then
    -- the same cap as a pay-at-the-desk booking (book_at_desk): these clubs replace at_desk ones
    select count(*) into v_upcoming from bookings
    where player_id = v_player and club_id = p_club and status = 'confirmed' and start_at > now();
    if v_upcoming >= c.max_upcoming_bookings then raise exception 'too_many_upcoming'; end if;

    if c.service_fee_usd = 0 then
      -- hard criterion 2: a $0 fee is the pay-at-the-desk path. Confirmed at once, no payment row of any kind.
      insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by,
                            price_usd, fee_usd, client_token)
      values (v_booking, p_club, p_court, v_player, p_start, p_end, 'confirmed', 'app', v_player, v_price, 0, p_token);
      return query select v_booking, null::uuid, 0::numeric, 0::numeric, 0::numeric, null::timestamptz, false;
      return;
    end if;

    -- the court price is frozen on the booking (paid at the desk); online, only the fee
    insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by,
                          hold_expires_at, price_usd, fee_usd, client_token)
    values (v_booking, p_club, p_court, v_player, p_start, p_end, 'pending', 'app', v_player, v_exp, v_price, c.service_fee_usd, p_token);
    insert into payments (id, booking_id, profile_id, club_id, provider, kind, amount_usd, fee_usd, total_usd)
    values (v_payment, v_booking, v_player, p_club, v_provider, 'fee_only', 0, c.service_fee_usd, c.service_fee_usd);
    return query select v_booking, v_payment, 0::numeric, c.service_fee_usd, c.service_fee_usd, v_exp, false;
    return;
  end if;

  -- 'simulated' (demo clubs, Model 1): court + fee, simulated. 0110: never the deployment's real provider — CourtBook
  -- takes no court price online
  insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by,
                        hold_expires_at, price_usd, fee_usd, client_token)
  values (v_booking, p_club, p_court, v_player, p_start, p_end, 'pending', 'app', v_player, v_exp, v_price, c.service_fee_usd, p_token);

  insert into payments (id, booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd)
  values (v_payment, v_booking, v_player, p_club, 'simulated', v_price, c.service_fee_usd, v_price + c.service_fee_usd);

  return query select v_booking, v_payment, v_price, c.service_fee_usd, v_price + c.service_fee_usd, v_exp, false;
exception
  when exclusion_violation then raise exception 'slot_taken';
  when unique_violation then
    -- Second line of defence for a token, as in book_at_desk. A duplicate token insert lands here and
    -- the whole call rolls back (including any holds it expired), so the retry still gets its own
    -- booking. The up-front check above is still needed: a retry whose expired slot has since been
    -- taken fails with slot_taken before reaching the insert (suite check 107u proves the difference).
    if p_token is not null then
      select * into e from bookings where player_id = v_player and client_token = p_token;
      if found then
        if e.court_id is distinct from p_court or e.start_at <> p_start or e.end_at <> p_end then
          raise exception 'token_reused';
        end if;
        return query
          select e.id, p.id, p.amount_usd, p.fee_usd, p.total_usd, e.hold_expires_at, true
          from (select 1) one left join payments p on p.booking_id = e.id;
        return;
      end if;
    end if;
    raise exception 'hold_conflict';
end $$;
revoke all on function hold_slot_core(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.book_at_desk_core(p_court uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_token uuid)
 RETURNS TABLE(booking_id uuid, price_usd numeric, already boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_player uuid := auth.uid();
  c clubs%rowtype;
  v_club uuid;
  v_mins numeric;
  v_price numeric;
  v_id uuid := gen_random_uuid();
  e bookings%rowtype;
  n int;
begin
  if v_player is null then raise exception 'not_authenticated'; end if;
  if p_token is null then raise exception 'token_required'; end if;
  -- a missing time is not a time: without this the comparisons below are null, not false, and a
  -- reused token would hand back the earlier booking
  if p_start is null or p_end is null then raise exception 'bad_range'; end if;
  if p_end <= p_start then raise exception 'bad_range'; end if;
  if p_start <= now() then raise exception 'slot_in_past'; end if;

  select club_id into v_club from courts where id = p_court and active;
  if v_club is null then raise exception 'court_not_found'; end if;

  select * into c from clubs where id = v_club and active for share;
  if not found then raise exception 'club_not_found'; end if;
  if c.payment_mode <> 'at_desk' then raise exception 'wrong_payment_mode'; end if;
  if p_start > now() + make_interval(days => c.booking_window_days) then raise exception 'beyond_booking_window'; end if;

  v_mins := extract(epoch from (p_end - p_start)) / 60;
  if v_mins < c.min_booking_minutes or v_mins > c.max_booking_minutes then raise exception 'bad_duration'; end if;

  perform 1 from profiles where id = v_player for no key update;   -- 9 Dec: NO KEY UPDATE (see the note at the top)

  select * into e from bookings where player_id = v_player and client_token = p_token;
  if found then
    if e.court_id is distinct from p_court or e.start_at is distinct from p_start or e.end_at is distinct from p_end then
      raise exception 'token_reused';
    end if;
    return query select e.id, e.price_usd, true;
    return;
  end if;

  -- An account being closed or deleted is refused HERE, holding its own profile row and no court yet. The deletion
  -- (delete_account_data) locks the courts first, then waits for that row: without this check the refusal came only at
  -- the first write, after this function had queued for those courts while holding the row — a deadlock that aborted
  -- the deletion run (supabase/tests/races/closed_account_booking.sh). Every closing path takes the profile row before
  -- writing, so a closure is either visible here or waits for this booking. After the retry-token answer (which writes
  -- nothing), so a retry is answered exactly as before; the refusal is the write guard's (account_closed).
  if deletion_requested(v_player) then raise exception 'account_closed'; end if;
  perform lock_courts(array[p_court]);
  perform expire_stale_holds(p_court);
  perform assert_valid_court_slot(v_club, p_court, p_start, p_end);

  select count(*) into n from bookings
  where player_id = v_player and club_id = v_club and status = 'confirmed' and start_at > now();
  if n >= c.max_upcoming_bookings then raise exception 'too_many_upcoming'; end if;

  v_price := quote_price(p_court, p_start, p_end);

  insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by,
                        price_usd, fee_usd, client_token)
  values (v_id, v_club, p_court, v_player, p_start, p_end, 'confirmed', 'app', v_player, v_price, 0, p_token);

  return query select v_id, v_price, false;
exception
  when exclusion_violation then raise exception 'slot_taken';
  when unique_violation then
    select * into e from bookings where player_id = v_player and client_token = p_token;
    if not found then raise; end if;
    if e.court_id is distinct from p_court or e.start_at is distinct from p_start or e.end_at is distinct from p_end then
      raise exception 'token_reused';
    end if;
    return query select e.id, e.price_usd, true;
end $function$;
revoke all on function book_at_desk_core(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------ the public doors
create or replace function hold_slot(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid default null)
returns table (booking_id uuid, payment_id uuid, amount_usd numeric, fee_usd numeric, total_usd numeric,
               hold_expires_at timestamptz, already boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not legacy_booking_allowed() then raise exception 'update_required'; end if;
  return query select * from hold_slot_core(p_club, p_court, p_start, p_end, p_token);
end $$;
revoke all on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) to authenticated;

create or replace function book_at_desk(p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid)
returns table (booking_id uuid, price_usd numeric, already boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not legacy_booking_allowed() then raise exception 'update_required'; end if;
  return query select * from book_at_desk_core(p_court, p_start, p_end, p_token);
end $$;
revoke execute on function book_at_desk(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function book_at_desk(uuid, timestamptz, timestamptz, uuid) to authenticated;

-- ------------------------------------------------------------------ accepted-price booking uses the cores
create or replace function reserve_quoted(p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid, p_quote jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := auth.uid();
  v_club uuid; v_mode text; e bookings%rowtype; r record; v_booking uuid; v_payment uuid; v_exp timestamptz;
  v_rec jsonb; f text; replay boolean := false;
begin
  if v_player is null then raise exception 'not_authenticated'; end if;
  if p_token is null then raise exception 'token_required'; end if;
  -- the accepted quote: every field present and of the right kind (amounts as numbers, at most 2 decimals)
  if p_quote is null or jsonb_typeof(p_quote) <> 'object' or jsonb_typeof(p_quote->'v') is distinct from 'number'
     or (p_quote->>'v')::numeric <> 1 then
    raise exception 'bad_quote';
  end if;
  foreach f in array array['court_id', 'start_at', 'end_at', 'payment_mode', 'currency'] loop
    if jsonb_typeof(p_quote->f) is distinct from 'string' then raise exception 'bad_quote'; end if;
  end loop;
  foreach f in array array['court_price', 'platform_fee', 'online_amount', 'at_club_amount', 'total'] loop
    if jsonb_typeof(p_quote->f) is distinct from 'number' or (p_quote->>f)::numeric < 0 or (p_quote->>f)::numeric <> round((p_quote->>f)::numeric, 2) then
      raise exception 'bad_quote';
    end if;
  end loop;
  begin
    if (p_quote->>'court_id')::uuid is distinct from p_court or (p_quote->>'start_at')::timestamptz is distinct from p_start
       or (p_quote->>'end_at')::timestamptz is distinct from p_end then
      raise exception 'quote_mismatch';
    end if;
  exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then raise exception 'bad_quote';
  end;

  -- a retry of a reservation that committed (lost answer): that booking, at the price it was recorded at
  select * into e from bookings where player_id = v_player and client_token = p_token;
  if found then
    if e.court_id is distinct from p_court or e.start_at <> p_start or e.end_at <> p_end then raise exception 'token_reused'; end if;
    select id into v_payment from payments where booking_id = e.id;
    return jsonb_build_object('result', replay_result(e.status), 'booking_id', e.id,
                              'payment_id', v_payment, 'hold_expires_at', e.hold_expires_at, 'replayed', true,
                              'status', e.status, 'quote', booking_recorded_quote(e.id));
  end if;

  select k.club_id, c.payment_mode into v_club, v_mode from courts k join clubs c on c.id = k.club_id where k.id = p_court;
  if v_club is null then raise exception 'court_not_found'; end if;

  begin   -- the reservation, undone as a whole if what it recorded is not what was accepted
    if v_mode = 'at_desk' then
      select r1.booking_id, null::uuid as payment_id, null::timestamptz as hold_expires_at, r1.already
        into r from book_at_desk_core(p_court, p_start, p_end, p_token) r1;   -- 0133: the reviewed body, not the public door
    else
      select * into r from hold_slot_core(v_club, p_court, p_start, p_end, p_token);   -- 0133
    end if;
    v_booking := r.booking_id; v_payment := r.payment_id; v_exp := r.hold_expires_at;
    if r.already then
      replay := true;           -- a concurrent call with this token committed first: that booking, at its recorded price
    else
      -- the mode it went through, read under the club lock the reservation function holds until commit
      select payment_mode into v_mode from clubs where id = v_club;
      v_rec := booking_recorded_quote(v_booking);
      if p_quote->>'payment_mode' <> v_mode or not quote_money_equal(v_rec, p_quote) then
        raise exception 'zz_price_changed';
      end if;
    end if;
  exception
    when raise_exception then
      if sqlerrm not in ('zz_price_changed', 'wrong_payment_mode') then raise; end if;
      -- nothing was recorded: answer with the authoritative quote as it is now
      return jsonb_build_object('result', 'price_changed', 'quote', booking_quote(p_court, p_start, p_end));
  end;
  if replay then
    select * into e from bookings where id = v_booking;
    return jsonb_build_object('result', replay_result(e.status), 'booking_id', e.id,
                              'payment_id', v_payment, 'hold_expires_at', e.hold_expires_at, 'replayed', true,
                              'status', e.status, 'quote', booking_recorded_quote(e.id));
  end if;
  return jsonb_build_object('result', case when v_payment is null then 'booked' else 'held' end, 'booking_id', v_booking,
                            'payment_id', v_payment, 'hold_expires_at', v_exp, 'replayed', false,
                            'status', case when v_payment is null then 'confirmed' else 'pending' end,
                            'quote', v_rec || jsonb_build_object('payment_mode', v_mode));
end $$;
revoke all on function reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb) from public, anon;
grant execute on function reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb) to authenticated;

-- ------------------------------------------------------------------ no commercial online fees while the door is open
create or replace function clubs_fee_online_needs_enforcement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_mode = 'fee_online' and not coalesce(new.is_demo, false) and legacy_booking_allowed()
     and (tg_op = 'INSERT' or old.payment_mode is distinct from 'fee_online' or old.is_demo is distinct from new.is_demo) then
    raise exception 'legacy_booking_open';
  end if;
  return new;
end $$;
revoke all on function clubs_fee_online_needs_enforcement() from public, anon, authenticated;
drop trigger if exists clubs_fee_online_needs_enforcement on clubs;
create trigger clubs_fee_online_needs_enforcement before insert or update of payment_mode, is_demo on clubs
  for each row execute function clubs_fee_online_needs_enforcement();

-- ------------------------------------------------------------------ only the database owner moves the switch (9 Dec, WS7)
-- The setting is the switch. app_settings is writable by the server key (service_role) for other settings, and no
-- client role has write rights at all; this guard makes 'legacy_booking' writable only by the database owner (the
-- reviewed workflow step, the migrations): a leaked server key, an admin page or any function running with a client's
-- rights cannot reopen the doors. (Functions running with the owner's rights could; none does.)
create or replace function legacy_booking_setting_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated', 'service_role', 'push_sender')
     and (case when tg_op = 'INSERT' then new.key when tg_op = 'DELETE' then old.key else old.key end = 'legacy_booking'
          or (tg_op = 'UPDATE' and new.key = 'legacy_booking')) then
    raise exception 'legacy_booking_owner_only' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function legacy_booking_setting_guard() from public, anon, authenticated;
drop trigger if exists app_settings_legacy_booking_guard on app_settings;
create trigger app_settings_legacy_booking_guard before insert or update or delete on app_settings
  for each row execute function legacy_booking_setting_guard();
