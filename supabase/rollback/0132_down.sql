-- Rollback of 0132 (payment state). Restores 0110's hold_slot, 0109's start_payment_attempt, record_attempt_result and
-- abandon_payment_attempt, 0105's attempts_to_check, and removes my_payment_state, payment_state_for,
-- payment_uncertainty_window and payment_attempts.provider_final_at. Safe at any time: nothing else depends on them.
-- What is lost: which timed-out attempts the provider later resolved (0109 treats every closed attempt as final again,
-- and stops asking about timed-out ones). Apply the app's rollback first if a build needs my_payment_state: without it
-- the 0.8.0 app blocks fee-online reservations (fails closed), it does not book unsafely.
drop function if exists my_payment_state(uuid);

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

create or replace function start_payment_attempt(p_payment uuid, p_request uuid)
returns table (attempt_id uuid, attempt_no int, provider text, amount_usd numeric, currency text, status text,
               session_url text, hold_expires_at timestamptz, already boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_player uuid := auth.uid();
  p payments%rowtype;
  b bookings%rowtype;
  a payment_attempts%rowtype;
  v_court uuid;
  v_n int;
begin
  if v_player is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'token_required'; end if;
  select * into p from payments where id = p_payment;
  if not found or p.profile_id is distinct from v_player then raise exception 'not_found'; end if;
  if p.kind <> 'fee_only' then raise exception 'wrong_payment_mode'; end if;
  -- 0108: a closing or closed account starts no new payment (its open holds are cancelled by the data step)
  if deletion_requested(v_player) then raise exception 'account_closed'; end if;

  perform 1 from clubs where id = p.club_id for share;
  select court_id into v_court from bookings where id = p.booking_id;
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p.booking_id for update;
  select * into p from payments where id = p_payment for update;
  perform 1 from payment_attempts where payment_id = p.id for update;

  -- the same request again (a double tap, a retry after a lost answer): the attempt it already made
  select * into a from payment_attempts where payment_id = p.id and request_key = p_request;
  if found then
    return query select a.id, a.attempt_no, a.provider, a.amount_usd, a.currency, a.status, a.session_url, b.hold_expires_at, true;
    return;
  end if;

  if p.status <> 'pending' or b.status <> 'pending' then raise exception 'not_payable'; end if;
  -- a new attempt needs a live hold; the deadline is never moved
  if b.hold_expires_at is null or b.hold_expires_at <= now() then raise exception 'hold_expired'; end if;
  select count(*) into v_n from payment_attempts where payment_id = p.id;
  if v_n >= 3 then raise exception 'attempts_exhausted'; end if;
  -- review of PR #34: never two unresolved attempts at once. An attempt still 'starting' or 'open' may yet take the
  -- money (a provider timeout is not a refusal); the server asks the provider about it first (/api/pay/start).
  if exists (select 1 from payment_attempts where payment_id = p.id and status in ('starting', 'open')) then
    raise exception 'attempt_in_progress';
  end if;

  -- 0109 (M1): the attempt keeps the deadline it was started under; a hold extended later never stretches it
  insert into payment_attempts (payment_id, club_id, attempt_no, request_key, provider, amount_usd, currency, hold_deadline)
  values (p.id, p.club_id, v_n + 1, p_request, p.provider, p.total_usd, p.currency, b.hold_expires_at)
  returning * into a;
  return query select a.id, a.attempt_no, a.provider, a.amount_usd, a.currency, a.status, a.session_url, b.hold_expires_at, false;
end $$;
revoke all on function start_payment_attempt(uuid, uuid) from public, anon;
grant execute on function start_payment_attempt(uuid, uuid) to authenticated;

create or replace function record_attempt_result(p_attempt uuid, p_result text, p_provider_ref text default null,
                                                 p_amount numeric default null, p_currency text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  a payment_attempts%rowtype;
  p payments%rowtype;
  b bookings%rowtype;
  v_court uuid;
  v_real boolean;
  v_outcome text;
  v_reason text;
  v_note text;
  v_currency text := upper(btrim(p_currency));
  v_ref text := btrim(p_provider_ref);
  v_deadline timestamptz;
  v_live boolean;
  v_closed boolean := false;
begin
  -- 0109: 'unknown_timeout' = CourtBook's own inference (the provider never knew the attempt for UNKNOWN_GRACE_MINUTES),
  -- recorded as expired with that reason, so the player is never told "no fee was taken" on it
  if p_result is null or p_result not in ('succeeded', 'failed', 'expired', 'unknown_timeout', 'pending') then raise exception 'bad_result'; end if;
  select * into a from payment_attempts where id = p_attempt;
  if not found then raise exception 'attempt_not_found'; end if;

  -- club → court → booking → payment → attempt
  perform 1 from clubs where id = a.club_id for share;
  select bk.court_id into v_court from payments py join bookings bk on bk.id = py.booking_id where py.id = a.payment_id;
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select bk.* into b from bookings bk where bk.id = (select booking_id from payments where id = a.payment_id) for update;
  select * into p from payments where id = a.payment_id for update;
  select * into a from payment_attempts where id = p_attempt for update;

  if p_result = 'pending' then
    update payment_attempts set last_checked_at = now(), checks = checks + 1 where id = a.id and status in ('starting', 'open');
    return 'pending';
  end if;

  if p_result in ('failed', 'expired', 'unknown_timeout') then
    -- ends the attempt only: the hold stays until its deadline or until the player releases it
    if a.status in ('starting', 'open') then
      update payment_attempts set status = case when p_result = 'failed' then 'failed' else 'expired' end,
             end_reason = case p_result when 'failed' then 'provider_failed' when 'expired' then 'provider_expired' else 'unknown_timeout' end,
             finished_at = now(), last_checked_at = now(), checks = checks + 1 where id = a.id;
      return p_result;
    end if;
    return 'ignored';   -- a success is never undone by a later failure; a finished attempt stays finished
  end if;

  -- 'succeeded': money was taken. From here on, every path records the charge.
  if v_ref is null or v_ref = '' or p_amount is null or p_amount <= 0 or v_currency is null or v_currency = '' then
    raise exception 'evidence_incomplete';
  end if;
  if a.status = 'succeeded' then
    if a.provider_ref = v_ref and exists (select 1 from fee_charges c where c.attempt_id = a.id and c.reason is distinct from 'extra_charge'
                                          and c.amount = p_amount and c.currency = v_currency) then
      return 'already_recorded';
    end if;
    -- the provider (or someone posing as it) now says something else about the same attempt: refused here. Only the
    -- provider's own transaction records, through reconcile_provider_charge, may add a second charge to it.
    raise exception 'attempt_evidence_conflict';
  end if;
  if exists (select 1 from fee_charges where provider = a.provider and provider_ref = v_ref) then
    raise exception 'duplicate_provider_ref';      -- one provider charge cannot pay for two attempts
  end if;

  v_real := a.provider <> 'simulated';
  -- 0109 (M1, Paul 26 Nov): CourtBook's own state decides; provider times are never needed and never trusted here.
  -- Confirmed only if the attempt is still unresolved, the payment and the hold still wait, the deadline the attempt was
  -- started under has not passed, and the court time has not begun. Anything else is recorded and owed back.
  -- the earlier of the deadline the attempt was started under and the hold's own (a hold extended later never
  -- stretches it; least() ignores a missing one)
  v_deadline := least(a.hold_deadline, b.hold_expires_at);
  v_live := p.status = 'pending' and b.status = 'pending' and b.start_at > now()
            and v_deadline is not null and now() <= v_deadline;
  if v_currency <> a.currency then v_outcome := 'wrong_currency'; v_reason := 'wrong_currency';
  elsif p_amount <> a.amount_usd then v_outcome := 'wrong_amount'; v_reason := 'wrong_amount';
  elsif p.status = 'paid' then v_outcome := 'duplicate'; v_reason := 'duplicate';
  elsif a.status in ('failed', 'expired') then
    -- 0109 (M1 rule 1): CourtBook had closed this attempt; that is final. The charge is owed back, whenever the provider
    -- says it was taken; the booking is never revived by it
    v_outcome := 'late'; v_reason := 'not_confirmed'; v_closed := true;
    v_note := 'paid after the attempt was closed (' || coalesce(a.end_reason, a.status) || ')';
  elsif p.status = 'pending' and b.status = 'pending' and deletion_requested(b.player_id) then
    -- 0108: money taken after the player closed their account. The account is being deleted, so the booking is never
    -- confirmed for it; the charge is recorded and owed back, as for any success after the hold ended. (Read without
    -- locking the profile: hold_slot takes profile → court, this path court → profile would invert it. A closure that
    -- commits after this check is the same as closing right after paying: the data step cancels the booking, D1.)
    v_outcome := 'late'; v_reason := 'not_confirmed'; v_note := 'paid after the account was closed';
  elsif p.status = 'pending' and b.status = 'pending' and b.start_at <= now() then
    -- 0109 (M1): never confirm a slot whose time has begun
    v_outcome := 'late'; v_reason := 'not_confirmed'; v_note := 'paid after the court time had begun';
  elsif p.status = 'pending' and b.status = 'pending' and not v_live then
    -- 0109 (M1 rule 2): discovered after the deadline the attempt was started under. Without trustworthy provider timing
    -- (none is recorded) the conservative outcome: owed back. Discovery time is never taken as the charge time.
    v_outcome := 'late'; v_reason := 'not_confirmed'; v_note := 'paid after the hold deadline';
  elsif v_live then v_outcome := 'confirmed';
  else v_outcome := 'late'; v_reason := 'not_confirmed';
  end if;

  if v_outcome = 'confirmed' then
    -- The hold still owns the slot (pending, even just past its deadline: 0014/0090). A business refusal while
    -- confirming must not lose the charge: it becomes a charge owed back. Transient errors (deadlock, serialization)
    -- are not caught: the whole call fails and the caller asks again.
    begin
      update bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
    exception when exclusion_violation or raise_exception or check_violation or foreign_key_violation then
      v_outcome := 'late'; v_reason := 'not_confirmed'; v_note := left('booking could not be confirmed: ' || sqlerrm, 200);
    end;
  end if;

  update payment_attempts set status = 'succeeded', outcome = v_outcome, provider_ref = v_ref,
         finished_at = now(), last_checked_at = now(), checks = checks + 1, note = coalesce(v_note, note)
  where id = a.id;
  insert into fee_charges (provider, provider_ref, attempt_id, payment_id, club_id, amount, currency, collected,
                           disposition, reason, refund_due_at)
  values (a.provider, v_ref, a.id, a.payment_id, a.club_id, p_amount, v_currency, v_real,
          case when v_outcome = 'confirmed' then 'kept' else 'refund_due' end, v_reason,
          case when v_outcome = 'confirmed' then null else now() end);

  if v_outcome = 'confirmed' then
    update payments set status = 'paid', paid_at = now(), collected = v_real, provider_ref = a.id::text where id = p.id;
    return 'confirmed';
  end if;
  -- money arrived for a payment that no longer waits for it: the payment row says so too (as confirm_payment does).
  -- Simulated money at a club since switched to the desk is left alone (the at_desk trigger refuses it); its charge
  -- above is the record.
  -- 0109: a late charge on an attempt CourtBook had closed, while the same hold is still live (another attempt may yet
  -- pay it): only the charge is owed back; the hold, its payment and the other attempt are left alone
  if v_outcome = 'late' and v_closed and v_live and not deletion_requested(b.player_id) then
    return v_outcome;
  end if;
  -- 0109 (M1): a hold past its deadline or its court time is ended, so the slot is visibly free (it was only waiting for
  -- someone to touch the court: expire_stale_holds). The 0108 closed-account case is left to the data step, as before.
  if v_outcome = 'late' and not v_live and b.status = 'pending' and not deletion_requested(b.player_id) then
    update bookings set status = 'expired' where id = b.id and status = 'pending';
  end if;
  if v_outcome = 'late' and p.status in ('pending', 'expired', 'failed')
     and (v_real or (select payment_mode from clubs where id = a.club_id) <> 'at_desk') then
    update payments set status = 'refund_due', paid_at = now(), collected = v_real, provider_ref = a.id::text,
           note = coalesce(v_note, 'paid after the hold ended or the booking was cancelled')
    where id = p.id;
  end if;
  return v_outcome;
exception when unique_violation then
  -- the same provider reference was recorded by another transaction meanwhile (on another attempt): everything this
  -- call did is undone, and it is refused by name, never answered as a success
  declare v_constraint text;
  begin
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint in ('fee_charges_provider_provider_ref_key', 'payment_attempts_provider_provider_ref_key') then
      raise exception 'duplicate_provider_ref';
    end if;
    raise;
  end;
end $$;
revoke all on function record_attempt_result(uuid, text, text, numeric, text) from public, anon, authenticated;
grant execute on function record_attempt_result(uuid, text, text, numeric, text) to service_role;

create or replace function abandon_payment_attempt(p_attempt uuid, p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  update payment_attempts set status = 'failed', end_reason = 'abandoned', finished_at = now(), note = left(p_note, 200)
  where id = p_attempt and status = 'starting'
  returning status into v_status;
  if v_status is null then
    select status into v_status from payment_attempts where id = p_attempt;
    if v_status is null then raise exception 'attempt_not_found'; end if;
  end if;
  return v_status;
end $$;
revoke all on function abandon_payment_attempt(uuid, text) from public, anon, authenticated;
grant execute on function abandon_payment_attempt(uuid, text) to service_role;

create or replace function attempts_to_check(p_min_age interval, p_max_age interval, p_limit int)
returns table (attempt_id uuid, provider text, status text, created_at timestamptz, last_checked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.provider, a.status, a.created_at, a.last_checked_at
  from payment_attempts a
  where a.status in ('starting', 'open') and a.created_at < now() - p_min_age and a.created_at > now() - p_max_age
  order by a.last_checked_at nulls first, a.created_at
  limit greatest(1, least(p_limit, 200));
$$;
create or replace function payment_reconciliation_health(p_provider text, p_overdue interval)
returns table (other_provider_attempts int, overdue_attempts int, oldest_unresolved timestamptz, open_issues int, reconciled_until timestamptz)
language sql stable security definer set search_path = public as $$
  select
    -- attempts this runner cannot ask about: unresolved ones of another provider, or any made recently by one (a
    -- runner configured for the wrong provider would otherwise skip them and report success)
    (select count(*) from payment_attempts
      where provider <> p_provider and (status in ('starting', 'open') or created_at > now() - p_overdue))::int,
    (select count(*) from payment_attempts where status in ('starting', 'open') and created_at < now() - p_overdue)::int,
    (select min(created_at) from payment_attempts where status in ('starting', 'open')),
    (select count(*) from payment_reconciliation_issues where resolved_at is null)::int,
    (select r.reconciled_until from payment_reconciliation r where r.provider = p_provider);
$$;
revoke all on function payment_reconciliation_health(text, interval) from public, anon, authenticated;
grant execute on function payment_reconciliation_health(text, interval) to service_role;

revoke all on function attempts_to_check(interval, interval, int) from public, anon, authenticated;
grant execute on function attempts_to_check(interval, interval, int) to service_role;
drop function if exists payment_state_for(uuid, uuid);
drop function if exists payment_uncertainty_window();
drop index if exists payment_attempts_unresolved;
alter table payment_attempts drop constraint if exists payment_attempts_final_shape;
alter table payment_attempts drop column if exists provider_final_at;
