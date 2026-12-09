-- DRAFT 0137 undo: booking_quote exactly as 0130 created it (copied from supabase/migrations/0130_price_acceptance.sql).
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
