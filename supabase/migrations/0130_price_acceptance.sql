-- 0130 (number provisional; final number set by the release sequence) — transaction-safe price acceptance (P0, 7 Dec).
--
-- Defect (ChatGPT on #342, AV-4): the player is shown a price, then hold_slot / book_at_desk compute the price again and
-- record whatever it is NOW. A price rule changed in between books the player at a price they never saw (shown $25,
-- booked $40), and the app says so only afterwards.
--
-- Contract (agreed with Aux on #345):
--   booking_quote(court, start, end) -> jsonb   the authoritative quote, every amount the player commits to:
--     {v, court_id, start_at, end_at, payment_mode, currency, court_price, platform_fee, online_amount, at_club_amount, total}
--   reserve_quoted(court, start, end, token, quote) -> jsonb
--     result 'booked' | 'held'  : reserved at EXACTLY the accepted quote (the quote it recorded is returned)
--     result 'ended'            : only on a replayed token whose booking has since expired, been released or cancelled
--     result 'price_changed'    : nothing booked, held or paid; the current authoritative quote is returned; the player
--                                 accepts it and retries (the same token may be reused: nothing was recorded)
--     raises 'bad_quote' (malformed), 'quote_mismatch' (another court, start or end), and the usual refusals.
--
-- How the accepted price is verified INSIDE the reservation transaction:
--   * the existing, reviewed reservation functions do the reservation (locks, slot checks, holds, payments, caps,
--     closed accounts) in a subtransaction;
--   * what they RECORDED (booking price and fee, payment amounts, the club's mode) is read back and compared with the
--     accepted quote, field by field, in cents; any difference rolls the subtransaction back and answers
--     'price_changed'. So a price that changes between the quote and the call, or during the call (a staff price edit
--     committed between two statements), is never booked unseen: what is compared is what was written.
--   * a change of payment model (club switched mode) makes the reservation function refuse (wrong_payment_mode) or
--     record other amounts: both answer 'price_changed' with the new quote.
--   * the client's amounts are never used for anything but this comparison; a manipulated amount is a mismatch.
--
-- Idempotency: the token keeps its meaning. A retry after a reservation that committed (lost answer) returns that
-- booking ('replayed': true) with the quote it was recorded at, whatever the retry carries: the player keeps the price
-- accepted first. A refused or price-changed attempt recorded nothing, so its token is free.
--
-- An existing hold is never repriced: its payment amounts are fixed when the hold is created and confirmation uses
-- them (confirm_payment, record_attempt_result). A price change applies to new reservations only (tests Q17, Q18).
--
-- hold_slot and book_at_desk are unchanged (builds that call them directly keep working; the website and the app move
-- to reserve_quoted). Undo: supabase/rollback/0130_down.sql.

-- ------------------------------------------------------------------ the quote
create or replace function booking_quote(p_court uuid, p_start timestamptz, p_end timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare k courts%rowtype; c clubs%rowtype; v_price numeric; v_fee numeric;
begin
  select * into k from courts where id = p_court and active;
  if not found then raise exception 'court_not_found'; end if;
  select * into c from clubs where id = k.club_id and active;
  if not found or not club_visible_to_me(c.id, c.is_demo) then raise exception 'club_not_found'; end if;
  v_price := quote_price(p_court, p_start, p_end);                         -- the one price rule (bad_range, no_price_rule …)
  v_fee := case when c.payment_mode = 'at_desk' then 0 else coalesce(c.service_fee_usd, 0) end;   -- book_at_desk records fee 0
  return jsonb_build_object(
    'v', 1, 'court_id', p_court, 'start_at', p_start, 'end_at', p_end, 'payment_mode', c.payment_mode, 'currency', 'USD',
    'court_price', round(v_price, 2), 'platform_fee', round(v_fee, 2),
    'online_amount', round(case c.payment_mode when 'simulated' then v_price + v_fee when 'fee_online' then v_fee else 0 end, 2),
    'at_club_amount', round(case c.payment_mode when 'simulated' then 0 else v_price end, 2),
    'total', round(v_price + v_fee, 2));
end $$;
revoke all on function booking_quote(uuid, timestamptz, timestamptz) from public;
grant execute on function booking_quote(uuid, timestamptz, timestamptz) to anon, authenticated;

-- the quote a booking was RECORDED at (its price and fee, its payment if any, the mode its payment implies)
create or replace function booking_recorded_quote(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'v', 1, 'court_id', b.court_id, 'start_at', b.start_at, 'end_at', b.end_at,
    -- no payment row: everything is paid at the club (an at_desk club, or a fee_online club whose fee was $0)
    'payment_mode', case when p.id is null then 'at_desk' when p.kind = 'fee_only' then 'fee_online' else 'simulated' end,
    'currency', coalesce(p.currency, b.currency),
    'court_price', round(b.price_usd, 2), 'platform_fee', round(coalesce(b.fee_usd, 0), 2),
    'online_amount', round(coalesce(p.total_usd, 0), 2),
    'at_club_amount', round(case when p.kind = 'court_and_fee' then 0 else b.price_usd end, 2),
    'total', round(b.price_usd + coalesce(b.fee_usd, 0), 2))
  from bookings b left join payments p on p.booking_id = b.id
  where b.id = p_booking
$$;
revoke all on function booking_recorded_quote(uuid) from public, anon, authenticated;

-- money fields compared, in cents; the mode compared separately (a recorded at_desk or $0-fee booking has no payment)
create or replace function quote_money_equal(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(a->>'currency', '') = coalesce(b->>'currency', '')
     and round((a->>'court_price')::numeric * 100) = round((b->>'court_price')::numeric * 100)
     and round((a->>'platform_fee')::numeric * 100) = round((b->>'platform_fee')::numeric * 100)
     and round((a->>'online_amount')::numeric * 100) = round((b->>'online_amount')::numeric * 100)
     and round((a->>'at_club_amount')::numeric * 100) = round((b->>'at_club_amount')::numeric * 100)
     and round((a->>'total')::numeric * 100) = round((b->>'total')::numeric * 100)
$$;
revoke all on function quote_money_equal(jsonb, jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------------ the reservation
-- What a replayed token's booking is now: a hold still waiting ('held'), confirmed ('booked'), or no longer either
-- ('ended': its hold expired or was released, or it was cancelled). An ended booking is never reported as booked.
create or replace function replay_result(p_status booking_status) returns text
language sql immutable set search_path = public as $$
  select case p_status when 'pending' then 'held' when 'confirmed' then 'booked' else 'ended' end
$$;
revoke all on function replay_result(booking_status) from public, anon, authenticated;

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
        into r from book_at_desk(p_court, p_start, p_end, p_token) r1;
    else
      select * into r from hold_slot(v_club, p_court, p_start, p_end, p_token);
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
