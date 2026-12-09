-- DRAFT 0137 (F-QP1, register 9 Dec): booking_quote refuses a length the booking itself would refuse.
-- NOT a migration yet: it needs its own review, number and authorization (0136 is staged; this would come after it).
--
-- Problem: quote_price (0036), and so booking_quote (0130), prices a length that is not a whole number of the club's
-- grid steps as whole steps: 60 minutes on a 90-minute grid is quoted 52.50 (one 90-minute step at 35/h). No booking
-- results (reserve_quoted and every booking path refuse it with bad_duration), but the player could be SHOWN a price for
-- a booking that cannot exist. The website never asks for such a length (src/lib/durations.ts, BookSheet options);
-- another client could.
-- Change: booking_quote answers 'bad_duration' for a length that is not a multiple of the grid, or shorter than the
-- club's minimum: the same words the booking paths use. Unchanged: bad_range (no or reversed times), too_long (above
-- the maximum, from quote_price), court_not_found, club_not_found, no_price_rule; every valid quote is the same number.
-- quote_price itself is NOT changed: the staff paths (book_at_desk_core, staff_book) price through it and keep their
-- own rules.
-- Side effect, on purpose: reserve_quoted's "price_changed" answer (0133) re-quotes with booking_quote; for an off-grid
-- length (refused before any booking) it now answers bad_duration instead of a quote for a length that cannot be booked.
-- Undo: supabase/drafts/0137_down.sql (0130's booking_quote, byte for byte).
create or replace function booking_quote(p_court uuid, p_start timestamptz, p_end timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare k courts%rowtype; c clubs%rowtype; v_price numeric; v_fee numeric; v_mins numeric;
begin
  select * into k from courts where id = p_court and active;
  if not found then raise exception 'court_not_found'; end if;
  select * into c from clubs where id = k.club_id and active;
  if not found or not club_visible_to_me(c.id, c.is_demo) then raise exception 'club_not_found'; end if;
  -- 0137 (F-QP1): a length the booking paths refuse is refused here too, in their words (bad_range and too_long stay
  -- quote_price's, as before)
  if p_start is not null and p_end is not null and isfinite(p_start) and isfinite(p_end) and p_end > p_start then
    v_mins := extract(epoch from (p_end - p_start)) / 60;
    if v_mins % c.slot_minutes <> 0 or v_mins < c.min_booking_minutes then raise exception 'bad_duration'; end if;
  end if;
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
