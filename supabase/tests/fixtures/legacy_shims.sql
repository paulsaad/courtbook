-- TEST-ONLY (WS9, 9 Dec): t_hold_slot and t_book_at_desk book through the accepted-price path (booking_quote →
-- reserve_quoted), with the SAME signatures, answers and refusals as the legacy doors hold_slot and book_at_desk.
-- Test suites that only need "a player reserves a slot" call these, so they keep passing when the legacy door is closed
-- (app_settings 'legacy_booking' = 'refused', or 0136). Never a migration; installed by supabase/tests/run.sh into
-- courtbook_test only. The legacy doors themselves stay tested by supabase/tests/legacy/enforce.sh.
--
-- SECURITY DEFINER like the doors they stand in for: the pre-checks below read courts and clubs as the doors did, not
-- through the caller's row-level security (a hidden demo club's court is club_not_found, not court_not_found).
-- auth.uid() is still the caller (the request's claims), which is all reserve_quoted and the cores use.
-- Parity: the refusals that the legacy cores raise BEFORE their reservation are checked here in the cores' own order
-- (the club named by the caller, at_desk vs online, the booking window, the court's club), because reserve_quoted takes
-- the club from the court and routes by the club's mode. Everything after is reserve_quoted running the same cores.
-- The quote: the authoritative one (booking_quote), accepted as a client accepts what it was shown, ONE reservation
-- call. If booking_quote itself refuses, a placeholder quote is sent so that the reservation raises the core's own
-- refusal (the legacy order); the transaction then ends with that error. Never two reservation passes in one
-- transaction: after reserve_quoted rolls its subtransaction back, a second pass would take the court and player rows
-- again in the same transaction, and a concurrent waiter can then end up waiting on this transaction (PostgreSQL
-- waits on the parent of a rolled-back subtransaction in a race): 40P01 under a 20-player herd (stress_m12 X1, 9 Dec).
-- reserve_quoted itself only reads after its rollback, so clients, which retry in a new transaction, are not exposed.
-- A null token (allowed by hold_slot) becomes a fresh one, as each such legacy call was a new reservation.

create or replace function t_reserve(p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid, p_mode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q jsonb; r jsonb; quote_error text;
begin
  begin
    q := booking_quote(p_court, p_start, p_end);
  exception when raise_exception then
    quote_error := sqlerrm;
    q := jsonb_build_object('v', 1, 'court_id', p_court, 'start_at', p_start, 'end_at', p_end, 'payment_mode', p_mode,
                            'currency', 'USD', 'court_price', 0, 'platform_fee', 0, 'online_amount', 0, 'at_club_amount', 0, 'total', 0);
  end;
  r := reserve_quoted(p_court, p_start, p_end, p_token, q);   -- one pass: a refusal raises here, as the legacy door did
  if r->>'result' = 'price_changed' then raise exception '%', coalesce(quote_error, 'price_changed'); end if;
  return r;
end $$;

create or replace function t_hold_slot(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid default null)
returns table (booking_id uuid, payment_id uuid, amount_usd numeric, fee_usd numeric, total_usd numeric,
               hold_expires_at timestamptz, already boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare c clubs%rowtype; r jsonb;
  v_provider text := coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated');
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_start <= now() then raise exception 'slot_in_past'; end if;
  select * into c from clubs where id = p_club and active;
  if not found then raise exception 'club_not_found'; end if;
  if c.payment_mode = 'at_desk' then raise exception 'wrong_payment_mode'; end if;
  if c.payment_mode = 'fee_online' and v_provider = 'simulated' and not c.is_demo then raise exception 'payments_not_configured'; end if;
  if p_start > now() + make_interval(days => c.booking_window_days) then raise exception 'beyond_booking_window'; end if;
  if not exists (select 1 from courts where id = p_court and club_id = p_club and active) then raise exception 'court_not_found'; end if;
  r := t_reserve(p_court, p_start, p_end, coalesce(p_token, gen_random_uuid()), c.payment_mode);
  return query
    select b.id, p.id, coalesce(p.amount_usd, 0::numeric), coalesce(p.fee_usd, 0::numeric), coalesce(p.total_usd, 0::numeric),
           b.hold_expires_at, coalesce((r->>'replayed')::boolean, false)
      from bookings b left join payments p on p.booking_id = b.id where b.id = (r->>'booking_id')::uuid;
end $$;

create or replace function t_book_at_desk(p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid)
returns table (booking_id uuid, price_usd numeric, already boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_club uuid; c clubs%rowtype; r jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_token is null then raise exception 'token_required'; end if;
  if p_start is null or p_end is null then raise exception 'bad_range'; end if;
  if p_end <= p_start then raise exception 'bad_range'; end if;
  if p_start <= now() then raise exception 'slot_in_past'; end if;
  select club_id into v_club from courts where id = p_court and active;
  if v_club is null then raise exception 'court_not_found'; end if;
  select * into c from clubs where id = v_club and active;
  if not found then raise exception 'club_not_found'; end if;
  if c.payment_mode <> 'at_desk' then raise exception 'wrong_payment_mode'; end if;
  r := t_reserve(p_court, p_start, p_end, p_token, 'at_desk');
  return query select b.id, b.price_usd, coalesce((r->>'replayed')::boolean, false) from bookings b where b.id = (r->>'booking_id')::uuid;
end $$;

revoke all on function t_reserve(uuid, timestamptz, timestamptz, uuid, text) from public, anon;
revoke all on function t_hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon;
revoke all on function t_book_at_desk(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function t_reserve(uuid, timestamptz, timestamptz, uuid, text) to authenticated;
grant execute on function t_hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) to authenticated;
grant execute on function t_book_at_desk(uuid, timestamptz, timestamptz, uuid) to authenticated;
