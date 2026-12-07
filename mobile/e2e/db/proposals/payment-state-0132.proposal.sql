-- PROPOSAL for Main (Aux, 7 Dec evening; number provisional: 0131 is #352). P0 payment uncertainty, server side.
-- Applied ONLY to the disposable local test database (stage 080c5x) to test the app against it. Not a migration.
--
-- ChatGPT's review of #351: the app's own lookup of "another payment still open" is not authoritative (a client read,
-- limited, racing), and a local timeout alone must not count as resolved. Product direction: a player may make a
-- genuinely separate new booking once the previous attempt has SAFELY left active processing, provided the old attempt
-- stays independently reconcilable and a late success creates the refund obligation (0109 already does the latter).
--
-- 1. An attempt is UNRESOLVED while it is starting/open, or after CourtBook's own timeout ('unknown_timeout') until the
--    provider gives a final answer for it (expired, failed, or a success, which 0109 records and owes back).
--    provider_final_at records that answer; record_attempt_result sets it.
-- 2. my_payment_state(): the server's answer for the signed-in player: clear | active | unresolved (+ the booking).
-- 3. hold_slot (and so reserve_quoted's fee paths) and start_payment_attempt refuse 'other_payment_unresolved' while the
--    player has an unresolved attempt on ANOTHER payment, under a per-player transaction lock (two holds or two
--    attempts started at the same moment cannot both pass). A token replay of an existing hold is not refused.
-- 3b. A delayed success of a timed-out attempt while the hold still waits confirms the booking (one charge), instead
--    of being owed back while the player pays a second time (record_attempt_result wrapper).
-- 4. attempts_to_check also returns unresolved timed-out attempts (any age), so the sweep keeps asking the provider
--    until it answers; a 'pending' answer rotates them like an open attempt (no starvation of the queue).
-- book_at_desk is not touched: nothing is paid in the app there.
--
-- Wrappers keep every reviewed function's body as it is (renamed *_core), so the diff to review is this file.

alter table payment_attempts add column if not exists provider_final_at timestamptz;
update payment_attempts set provider_final_at = coalesce(finished_at, created_at)
 where provider_final_at is null and (status = 'succeeded' or end_reason in ('provider_failed', 'provider_expired', 'abandoned'));

create or replace function attempt_unresolved(p_status text, p_end_reason text, p_final timestamptz) returns boolean
language sql immutable set search_path = public as $$
  select p_status in ('starting', 'open') or (p_status in ('expired', 'failed') and p_end_reason = 'unknown_timeout' and p_final is null)
$$;
revoke all on function attempt_unresolved(text, text, timestamptz) from public, anon, authenticated;

-- the player's most pressing unresolved attempt (active first). p_except_payment: the payment about to be paid; only ITS
-- ACTIVE attempt is left out (start_payment_attempt answers that one itself: the same page, or attempt_in_progress).
-- Its timed-out attempt is NOT left out: a second attempt for the same payment while the first may still be paid is
-- exactly the duplicate charge this prevents (review of #353, item 3).
create or replace function payment_state_for(p_player uuid, p_except_payment uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object('v', 1, 'state', case when a.status in ('starting', 'open') then 'active' else 'unresolved' end,
                              'payment_id', p.id, 'booking_id', p.booking_id, 'attempt_id', a.id,
                              'hold_ended', b.status <> 'pending' or b.hold_expires_at is null or b.hold_expires_at <= now())
      from payment_attempts a join payments p on p.id = a.payment_id join bookings b on b.id = p.booking_id
     where p.profile_id = p_player and attempt_unresolved(a.status, a.end_reason, a.provider_final_at)
       and (p_except_payment is null or p.id <> p_except_payment or a.status not in ('starting', 'open'))
     order by (a.status in ('starting', 'open')) desc, a.created_at desc
     limit 1), jsonb_build_object('v', 1, 'state', 'clear'))
$$;
revoke all on function payment_state_for(uuid, uuid) from public, anon, authenticated;

-- p_except_payment: the payment the player is about to pay (its own attempt is not "another" payment)
create or replace function my_payment_state(p_except_payment uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return payment_state_for(auth.uid(), p_except_payment);
end $$;
revoke all on function my_payment_state(uuid) from public, anon;
grant execute on function my_payment_state(uuid) to authenticated;

-- ------------------------------------------------------------------ enforcement
alter function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) rename to hold_slot_core;
revoke all on function hold_slot_core(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
create function hold_slot(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid default null)
returns table(booking_id uuid, payment_id uuid, amount_usd numeric, fee_usd numeric, total_usd numeric, hold_expires_at timestamptz, already boolean)
language plpgsql security definer set search_path = public as $$
declare v_player uuid := auth.uid();
begin
  if v_player is not null then
    perform pg_advisory_xact_lock(hashtextextended('payment-player:' || v_player::text, 0));
    -- a retry of this token's own hold is answered by the reviewed function as before (lost answer)
    if not (p_token is not null and exists (select 1 from bookings x where x.player_id = v_player and x.client_token = p_token))
       and payment_state_for(v_player)->>'state' <> 'clear' then
      raise exception 'other_payment_unresolved';
    end if;
  end if;
  return query select * from hold_slot_core(p_club, p_court, p_start, p_end, p_token);
end $$;
revoke all on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) to authenticated;

alter function start_payment_attempt(uuid, uuid) rename to start_payment_attempt_core;
revoke all on function start_payment_attempt_core(uuid, uuid) from public, anon, authenticated;
create function start_payment_attempt(p_payment uuid, p_request uuid)
returns table(attempt_id uuid, attempt_no integer, provider text, amount_usd numeric, currency text, status text, session_url text, hold_expires_at timestamptz, already boolean)
language plpgsql security definer set search_path = public as $$
declare v_player uuid := auth.uid();
begin
  if v_player is not null then
    perform pg_advisory_xact_lock(hashtextextended('payment-player:' || v_player::text, 0));
    -- another payment of this player still processing or unknown, or an earlier attempt of THIS payment that CourtBook
    -- timed out before the provider answered: no second payment may start
    if payment_state_for(v_player, p_payment)->>'state' <> 'clear' then raise exception 'other_payment_unresolved'; end if;
  end if;
  return query select * from start_payment_attempt_core(p_payment, p_request);
end $$;
revoke all on function start_payment_attempt(uuid, uuid) from public, anon;
grant execute on function start_payment_attempt(uuid, uuid) to authenticated;

alter function record_attempt_result(uuid, text, text, numeric, text) rename to record_attempt_result_core;
revoke all on function record_attempt_result_core(uuid, text, text, numeric, text) from public, anon, authenticated;
create function record_attempt_result(p_attempt uuid, p_result text, p_provider_ref text default null, p_amount numeric default null, p_currency text default null)
returns text language plpgsql security definer set search_path = public as $$
declare v text; a payment_attempts%rowtype;
begin
  select * into a from payment_attempts where id = p_attempt;
  if found and p_result in ('pending', 'unknown_timeout') and a.status in ('expired', 'failed') and a.end_reason = 'unknown_timeout' and a.provider_final_at is null then
    -- still no final answer for a timed-out attempt: rotate it in the queue, as 'pending' does for an open one
    update payment_attempts set last_checked_at = now(), checks = checks + 1 where id = p_attempt;
    return 'pending';
  end if;
  -- (review of #353, item 3) the provider's delayed success for an attempt CourtBook timed out: while the hold still
  -- waits and no later attempt exists (none can start while this one is unresolved, see above), it is this booking's
  -- one payment, so it confirms the booking instead of being owed back and paid a second time. 0109's "a closed
  -- attempt is final" protected against a second attempt paying meanwhile, which 0132 now prevents. With the hold
  -- ended, 0109's rule applies unchanged (owed back).
  if found and p_result = 'succeeded' and a.status = 'expired' and a.end_reason = 'unknown_timeout' and a.provider_final_at is null
     and not exists (select 1 from payment_attempts x where x.payment_id = a.payment_id and x.id <> a.id and x.created_at > a.created_at) then
    update payment_attempts set status = 'open', end_reason = null, finished_at = null where id = p_attempt and status = 'expired';
  end if;
  v := record_attempt_result_core(p_attempt, p_result, p_provider_ref, p_amount, p_currency);
  -- the provider's own final answer (never CourtBook's timeout): the attempt is resolved from now on
  update payment_attempts set provider_final_at = now()
   where id = p_attempt and provider_final_at is null
     and (status = 'succeeded' or (p_result in ('failed', 'expired') and status in ('failed', 'expired')));
  return v;
end $$;
revoke all on function record_attempt_result(uuid, text, text, numeric, text) from public, anon, authenticated;
grant execute on function record_attempt_result(uuid, text, text, numeric, text) to service_role;

alter function attempts_to_check(interval, interval, integer) rename to attempts_to_check_core;
revoke all on function attempts_to_check_core(interval, interval, integer) from public, anon, authenticated;
create function attempts_to_check(p_min_age interval, p_max_age interval, p_limit integer)
returns table(attempt_id uuid, provider text, status text, created_at timestamptz, last_checked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.provider, a.status, a.created_at, a.last_checked_at
  from payment_attempts a
  where (a.status in ('starting', 'open') and a.created_at < now() - p_min_age and a.created_at > now() - p_max_age)
     or attempt_unresolved(a.status, a.end_reason, a.provider_final_at) and a.status in ('expired', 'failed')
  order by a.last_checked_at nulls first, a.created_at
  limit greatest(1, least(p_limit, 200));
$$;
revoke all on function attempts_to_check(interval, interval, integer) from public, anon, authenticated;
grant execute on function attempts_to_check(interval, interval, integer) to service_role;
