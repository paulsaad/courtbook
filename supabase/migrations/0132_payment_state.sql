-- 0132 (draft, 8 Dec; local only, applied nowhere remote): payment state — the authoritative answer to "may this player
-- start another online payment?", and one definition of an UNRESOLVED payment attempt. Campaign WS1; replaces Aux's
-- proposal mobile/e2e/db/proposals/payment-state-0132.proposal.sql (#354), whose number, RPC name and answer shape it
-- keeps (my_payment_state → {v:1, state: clear|active|unresolved, payment_id, booking_id, attempt_id, hold_ended}), so
-- the app needs no change. Number: 0131 is retired (it was #352's push-token claim, folded into 0124 in the integrated
-- line); this is 0132 everywhere. Contract: docs/payments/PAYMENT-STATE-0132.md.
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
--
-- What it distinguishes (rows that already exist, now with one more fact):
--   reservation / hold          bookings.status = 'pending' with hold_expires_at
--   logical payment             payments (one per booking; kind 'fee_only' for online fees)
--   provider attempt            payment_attempts (one external reference each, at most 3 per payment)
--   UNRESOLVED attempt          payment_attempts.provider_final_at IS NULL: starting, open, or closed by CourtBook's own
--                               timeout ('expired' / end_reason 'unknown_timeout') before the provider answered
--   definitively failed         'failed'/'expired' with provider_failed / provider_expired / abandoned (provider_final_at set)
--   late success                a success recorded as owed back ('late', fee_charges refund_due / not_confirmed)
--   duplicate success           'duplicate' / 'extra_charge' charges, owed back
--   refund obligation           fee_charges.disposition = 'refund_due' until the provider's refund is recorded
--
-- Rules (invariant numbers: the campaign's WS1 list):
--   S  No new attempt of a payment while any earlier attempt of THAT payment is unresolved, whatever its age (inv. 1).
--      Bounded in practice by the hold: once it ends, no attempt of that payment starts anyway.
--   P  No new hold that needs an online payment, and no new attempt, while the player has an unresolved attempt on
--      ANOTHER payment younger than payment_uncertainty_window() (24 h, Paul's decision D1). Older unresolved attempts
--      stop blocking (inv. 10: a provider that never answers cannot lock a player out for ever); they stay unresolved,
--      are still asked about by the sweep and reconciled, and any success is still recorded and owed back (inv. 5, 6).
--      Pay-at-club bookings (at_desk clubs, $0-fee clubs) and demo holds are never refused (inv. 9: per player only).
--   T  CourtBook's own timeout never resolves an attempt (inv. 2). Only the provider's own answer does, or abandonment
--      before the provider was told. A success that arrives for a timed-out attempt is judged exactly as one for an open
--      attempt: confirmed only while the payment and the hold still wait, within the deadline the attempt was started
--      under, before the court time (0109's rule, inv. 3); otherwise recorded and owed back. A booking that is not
--      'pending' (cancelled, expired, taken over) is never revived (inv. 4).
--   Q  attempts_to_check returns every unresolved attempt (any age), least recently checked first, so the sweep keeps
--      asking until the provider answers and no attempt is starved (inv. 5, 8).
--   Duplicate callbacks, out-of-order answers, simultaneous starts: unchanged 0105/0109 guards (unique provider
--   references, one charge per attempt, lock order); every decision here is taken under the player row lock (rule P)
--   or the court → booking → payment → attempt locks (rules S, T), so it survives restarts and races (inv. 7, 8).
--
-- Lock order unchanged: club (share) → profile → court → booking → payment → payment_attempts → fee_charges.
-- start_payment_attempt now also takes the profile row (it took club → court → ...), as hold_slot always has.
-- Not assumed of any provider: finality, idempotency, a status endpoint, refunds (no provider code changes here).

-- ------------------------------------------------------------------ data
alter table payment_attempts add column if not exists provider_final_at timestamptz;
-- resolved before 0132: everything except starting / open / CourtBook's own timeout (0109 recorded that as 'expired'
-- with end_reason 'unknown_timeout'; a provider answer after it was then ignored, so none can be told apart: unresolved)
update payment_attempts set provider_final_at = coalesce(finished_at, created_at)
 where provider_final_at is null
   and not (status in ('starting', 'open') or (status = 'expired' and end_reason = 'unknown_timeout'));
alter table payment_attempts drop constraint if exists payment_attempts_final_shape;
alter table payment_attempts add constraint payment_attempts_final_shape
  check ((provider_final_at is null) = (status in ('starting', 'open') or (status = 'expired' and end_reason = 'unknown_timeout')));
create index if not exists payment_attempts_unresolved on payment_attempts (payment_id) where provider_final_at is null;

-- D1 (Paul): how long an unresolved attempt blocks the same player's OTHER online payments. A change is a migration.
create or replace function payment_uncertainty_window() returns interval
language sql immutable set search_path = public as $$ select interval '24 hours' $$;
revoke all on function payment_uncertainty_window() from public, anon;
grant execute on function payment_uncertainty_window() to authenticated, service_role;

-- ------------------------------------------------------------------ the answer
-- The player's most pressing BLOCKING unresolved attempt (active first, then the newest), or clear.
-- p_except_payment: the payment about to be paid; only ITS ACTIVE attempt is left out (start_payment_attempt answers that
-- one itself: the same page, or attempt_in_progress). Its timed-out unresolved attempt still blocks (rule S).
create or replace function payment_state_for(p_player uuid, p_except_payment uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object('v', 1, 'state', case when a.status in ('starting', 'open') then 'active' else 'unresolved' end,
                              'payment_id', p.id, 'booking_id', p.booking_id, 'attempt_id', a.id,
                              'hold_ended', b.status <> 'pending' or b.hold_expires_at is null or b.hold_expires_at <= now(),
                              'since', a.created_at,
                              'blocks_until', case when p.id is not distinct from p_except_payment then null
                                                   else a.created_at + payment_uncertainty_window() end)
      from payment_attempts a join payments p on p.id = a.payment_id join bookings b on b.id = p.booking_id
     where p.profile_id = p_player and a.provider_final_at is null
       -- (is not distinct from: with no p_except_payment, "p.id = null" would be null and drop every row)
       and not (p.id is not distinct from p_except_payment and a.status in ('starting', 'open'))
       and (p.id is not distinct from p_except_payment or a.created_at > now() - payment_uncertainty_window())
     order by (a.status in ('starting', 'open')) desc, a.created_at desc
     limit 1), jsonb_build_object('v', 1, 'state', 'clear'))
$$;
revoke all on function payment_state_for(uuid, uuid) from public, anon, authenticated;

create or replace function my_payment_state(p_except_payment uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return payment_state_for(auth.uid(), p_except_payment);
end $$;
revoke all on function my_payment_state(uuid) from public, anon;
grant execute on function my_payment_state(uuid) to authenticated;

-- ------------------------------------------------------------------ rule P on the hold (0110's hold_slot + the check)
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
revoke all on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function hold_slot(uuid, uuid, timestamptz, timestamptz, uuid) to authenticated;

-- ------------------------------------------------------------------ rules S and P on the attempt (0109's + the checks)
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
  -- 0132: the player row, in the documented order (club → profile → court → booking → payment → attempts), as hold_slot
  -- takes it: every new hold that needs an online payment and every new attempt of this player is decided one at a time
  perform 1 from profiles where id = v_player for no key update;   -- 9 Dec: NO KEY UPDATE (see the note at the top)
  -- 9 Dec (lock audit WS2, L07i): checked again under the player lock, as hold_slot and book_at_desk do. The check above
  -- ran unlocked: an account closed after it (close_account_internal takes this row first) would otherwise let this call
  -- go on to the court while the deletion data step holds the court and waits for this row: a deadlock, and an attempt
  -- started for a closing account.
  if deletion_requested(v_player) then raise exception 'account_closed'; end if;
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
  -- 0132 (WS1 rule S, invariant 1): an earlier attempt of THIS payment that CourtBook closed by its own timeout before the
  -- provider gave a final answer may still be paid. No second attempt while it is unresolved, whatever its age (the hold
  -- bounds it: once the hold ends, no attempt starts anyway).
  if exists (select 1 from payment_attempts where payment_id = p.id and provider_final_at is null) then
    raise exception 'other_payment_unresolved';
  end if;
  -- 0132 (WS1 rule P): another payment of this player whose outcome is not known, younger than the uncertainty window
  if payment_state_for(v_player, p.id)->>'state' <> 'clear' then raise exception 'other_payment_unresolved'; end if;

  -- 0109 (M1): the attempt keeps the deadline it was started under; a hold extended later never stretches it
  -- 9 Dec (WS6 stress, seed 42): created_at is the moment the attempt was decided, under the locks above
  -- (clock_timestamp), not the start of this transaction (now()). A start that waited for the lock while another
  -- transaction resolved the earlier attempt would otherwise carry a time BEFORE that resolution, and every later
  -- reading of the order (the finance check's rule S/P history, the 24-hour window) would see an overlap that never was.
  insert into payment_attempts (payment_id, club_id, attempt_no, request_key, provider, amount_usd, currency, hold_deadline, created_at)
  values (p.id, p.club_id, v_n + 1, p_request, p.provider, p.total_usd, p.currency, b.hold_expires_at, clock_timestamp())
  returning * into a;
  return query select a.id, a.attempt_no, a.provider, a.amount_usd, a.currency, a.status, a.session_url, b.hold_expires_at, false;
end $$;
revoke all on function start_payment_attempt(uuid, uuid) from public, anon;
grant execute on function start_payment_attempt(uuid, uuid) to authenticated;

-- ------------------------------------------------------------------ rule T (0109's record_attempt_result + resolution)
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

  -- 0132: an attempt is UNRESOLVED while provider_final_at is null: starting, open, or closed by CourtBook's own timeout
  -- (unknown_timeout) before the provider gave a final answer. Only the provider's own answer resolves it.
  if p_result = 'pending' then
    -- 0132: also a timed-out attempt still waiting for the provider (rotated in the sweep queue, never starved)
    update payment_attempts set last_checked_at = now(), checks = checks + 1 where id = a.id and provider_final_at is null;
    return 'pending';
  end if;

  if p_result in ('failed', 'expired', 'unknown_timeout') then
    -- ends the attempt only: the hold stays until its deadline or until the player releases it
    if a.status in ('starting', 'open') then
      update payment_attempts set status = case when p_result = 'failed' then 'failed' else 'expired' end,
             end_reason = case p_result when 'failed' then 'provider_failed' when 'expired' then 'provider_expired' else 'unknown_timeout' end,
             -- 0132: the provider's own failure or expiry resolves the attempt; CourtBook's timeout does not (invariant 2)
             provider_final_at = case when p_result = 'unknown_timeout' then null else now() end,
             finished_at = now(), last_checked_at = now(), checks = checks + 1 where id = a.id;
      return p_result;
    end if;
    if a.provider_final_at is null then
      -- 0132: closed by CourtBook's timeout, still unresolved
      if p_result = 'unknown_timeout' then
        -- the provider still does not know it: nothing changes; rotated in the sweep queue
        update payment_attempts set last_checked_at = now(), checks = checks + 1 where id = a.id;
        return 'pending';
      end if;
      -- the provider's own final answer, after CourtBook's timeout: resolved, nothing was taken
      update payment_attempts set status = case when p_result = 'failed' then 'failed' else 'expired' end,
             end_reason = case when p_result = 'failed' then 'provider_failed' else 'provider_expired' end,
             provider_final_at = now(), last_checked_at = now(), checks = checks + 1,
             note = left(coalesce(note || '; ', '') || 'provider answered after CourtBook''s timeout', 200)
       where id = a.id;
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
  elsif a.status in ('failed', 'expired') and a.provider_final_at is not null then
    -- 0132: only a closure the PROVIDER gave (failed, expired) or that never reached it (abandoned) is final here. An
    -- attempt closed by CourtBook's own timeout is still unresolved: its success is judged below exactly as an open
    -- attempt's (the hold still waits and is within the deadline it was started under → confirmed; otherwise owed
    -- back). No second attempt of the payment can exist meanwhile (start_payment_attempt, rule S).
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

  -- 9 Dec (WS6 stress, seed 42, 10,000 operations): the FIRST final answer's time is kept. A success reported after the
  -- provider had already said failed or expired (T11) must not move provider_final_at later: a second attempt started in
  -- between was started after a resolution, and the record must still say so (the finance check reads this order).
  update payment_attempts set status = 'succeeded', outcome = v_outcome, provider_ref = v_ref, provider_final_at = coalesce(provider_final_at, now()),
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

-- abandoned = never reached the provider, or the provider refused to create it: resolved
create or replace function abandon_payment_attempt(p_attempt uuid, p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  update payment_attempts set status = 'failed', end_reason = 'abandoned', provider_final_at = now(), finished_at = now(), note = left(p_note, 200)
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

-- ------------------------------------------------------------------ health (0106's, with 0132's meaning of unresolved)
-- An attempt CourtBook timed out before the provider answered is still unresolved: it counts as overdue past p_overdue
-- (a person reconciles it with the provider's records) and as the oldest unresolved. Same signature and grants as 0106.
create or replace function payment_reconciliation_health(p_provider text, p_overdue interval)
returns table (other_provider_attempts int, overdue_attempts int, oldest_unresolved timestamptz, open_issues int, reconciled_until timestamptz)
language sql stable security definer set search_path = public as $$
  select
    (select count(*) from payment_attempts
      where provider <> p_provider and (provider_final_at is null or created_at > now() - p_overdue))::int,
    (select count(*) from payment_attempts where provider_final_at is null and created_at < now() - p_overdue)::int,
    (select min(created_at) from payment_attempts where provider_final_at is null),
    (select count(*) from payment_reconciliation_issues where resolved_at is null)::int,
    (select r.reconciled_until from payment_reconciliation r where r.provider = p_provider);
$$;
revoke all on function payment_reconciliation_health(text, interval) from public, anon, authenticated;
grant execute on function payment_reconciliation_health(text, interval) to service_role;

-- ------------------------------------------------------------------ rule Q: the sweep keeps asking
-- every unresolved attempt older than p_min_age, least recently checked first. p_max_age is kept in the signature for
-- the deployed sweep route but no longer excludes anything: an unresolved attempt is asked about until the provider
-- answers (before 0132, a timed-out attempt was never asked about again, so a late success could go unrecorded).
create or replace function attempts_to_check(p_min_age interval, p_max_age interval, p_limit int)
returns table (attempt_id uuid, provider text, status text, created_at timestamptz, last_checked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.provider, a.status, a.created_at, a.last_checked_at
  from payment_attempts a
  where a.provider_final_at is null and a.created_at < now() - p_min_age
  order by a.last_checked_at nulls first, a.created_at
  limit greatest(1, least(p_limit, 200));
$$;
revoke all on function attempts_to_check(interval, interval, int) from public, anon, authenticated;
grant execute on function attempts_to_check(interval, interval, int) to service_role;
