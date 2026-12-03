-- 0110 (draft, M12 only; isolated branch like 0105–0109, applied nowhere): CourtBook never takes the court price online.
--
-- Agreed model (Model 2, 24 Nov): the club collects the full court price at its desk; CourtBook collects only its
-- booking fee online. The only path that puts a court price into a payment row is Model 1 ('simulated' clubs, demo
-- only), and it is meant to be simulated. But hold_slot stamped that court-and-fee payment with the DEPLOYMENT's provider
-- (app.payment_provider), and confirm_payment accepts a real provider's receipt for it. Found by the payment-integrity
-- audit (1 Dec), on a scratch database: with app.payment_provider = 'whish', a hold at a demo club produced a
-- court_and_fee payment of $31 (court $30 + fee $1) under 'whish', and confirm_payment recorded it paid and collected.
-- /api/pay/simulate would have asked that provider for the full $31 the day its start() is implemented.
--
-- Now: hold_slot writes a Model 1 (court + fee) payment as 'simulated', whatever provider the deployment uses. Demo
-- clubs keep working (and moving no money) after a real provider is configured. Everything else is 0105's. With the
-- /api/pay/simulate change in the same PR (Model 1 never calls a real provider), no path creates or charges a
-- court-and-fee payment under a real provider.
--
-- Deliberately NOT added: a table constraint refusing kind = 'court_and_fee' with a real provider. The pilot-era rules
-- 0052–0055 still handle such rows (late real-gateway receipts, legacy refund recovery; run.sh 101–103), and whether
-- any exist on live has not been checked (read-only: select count(*) from payments where kind = 'court_and_fee' and
-- provider <> 'simulated'). Adding it is a separate decision once that count is known.

-- the hold: 0105's hold_slot, with only the Model 1 provider changed
create or replace function hold_slot(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid default null)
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

  perform 1 from profiles where id = v_player for update;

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
revoke all on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) to authenticated;
