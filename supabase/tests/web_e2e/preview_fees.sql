-- #199 evidence for the booking ticket (preview only): two fee-online bookings for Omar at the demo club, made with
-- direct rows as the M12 flow leaves them (simulated provider): one confirmed with its MatchSlot fee kept, one
-- cancelled by the club with the fee owed back. The club is back at the desk afterwards, so the page must take the fee
-- from each booking's own payment record, not from the club's mode (#199 round 7). Skipped without M12 (0105).
do $$
declare o uuid := 'e2e00000-0000-4000-8000-000000000005'; c uuid; k uuid; d date := (now() at time zone 'Asia/Beirut')::date + 3;
  b1 uuid := 'e2e0f000-0000-4000-8000-000000000001'; b2 uuid := 'e2e0f000-0000-4000-8000-000000000002';
  p1 uuid := 'e2e0f000-0000-4000-8000-000000000011'; p2 uuid := 'e2e0f000-0000-4000-8000-000000000012';
  a1 uuid := 'e2e0f000-0000-4000-8000-000000000021'; a2 uuid := 'e2e0f000-0000-4000-8000-000000000022';
begin
  if to_regclass('public.fee_charges') is null then return; end if;
  select id into c from clubs where slug = 'batroun';
  update clubs set payment_mode = 'fee_online' where id = c;   -- as when these were paid; back at the desk below
  select id into k from courts where club_id = c order by sort offset 1 limit 1;
  insert into bookings (id, club_id, court_id, player_id, status, source, start_at, end_at, price_usd, fee_usd)
  values (b1, c, k, o, 'confirmed', 'app', (d + time '18:00') at time zone 'Asia/Beirut', (d + time '19:30') at time zone 'Asia/Beirut', 30, 1),
         (b2, c, k, o, 'confirmed', 'app', (d + time '20:00') at time zone 'Asia/Beirut', (d + time '21:00') at time zone 'Asia/Beirut', 20, 1);
  insert into payments (id, booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status, paid_at, kind)
  values (p1, b1, o, c, 'simulated', 0, 1, 1, 'paid', now(), 'fee_only'), (p2, b2, o, c, 'simulated', 0, 1, 1, 'paid', now(), 'fee_only');
  -- provider_final_at (0132): a succeeded attempt carries the time of the provider's final answer
  insert into payment_attempts (id, payment_id, club_id, attempt_no, request_key, provider, status, amount_usd, provider_ref, outcome, finished_at, provider_final_at)
  values (a1, p1, c, 1, gen_random_uuid(), 'simulated', 'succeeded', 1, 'sim-e2e-1', 'confirmed', now(), now()),
         (a2, p2, c, 1, gen_random_uuid(), 'simulated', 'succeeded', 1, 'sim-e2e-2', 'confirmed', now(), now());
  insert into fee_charges (provider, provider_ref, attempt_id, payment_id, club_id, amount, currency, collected, disposition)
  values ('simulated', 'sim-e2e-1', a1, p1, c, 1, 'USD', false, 'kept');
  update bookings set status = 'cancelled', cancelled_at = now() where id = b2;
  insert into fee_charges (provider, provider_ref, attempt_id, payment_id, club_id, amount, currency, collected, disposition, reason, refund_due_at)
  values ('simulated', 'sim-e2e-2', a2, p2, c, 1, 'USD', false, 'refund_due', 'club_cancelled', now());
  update clubs set payment_mode = 'at_desk' where id = c;      -- the pilot mode: the page must still read the payment record
end $$;
