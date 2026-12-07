-- 0123 Booking confirmations (PR #292 §1 and §1.1; contract docs/notifications/CONTRACT-080.md §2).
-- Every successful booking gets exactly ONE in-app confirmation for its player, ever: pay-at-the-club, desk bookings
-- for a player, a game's court booking and a hold confirmed by a payment alike (Paul P3b). It carries booking_id only;
-- the text names court, day, time, club, amount, currency and payment status (D3: in the app only, never in a push).
--
-- How "exactly one" holds:
--   * LEDGER booking_confirmations (booking_id primary key): every path writes the ledger row and the notice through ONE
--     function, confirm_booking_notice, in one guarded block, so they succeed or fail together. Players may delete their
--     notices (0042), so "is there a notice?" is never the test: the ledger is.
--   * PATHS: (1) at commit of the confirming transaction (deferred constraint trigger); if that fails, (2) the 0119
--     queue (notice_outbox), whose delivery calls the same function; if queuing fails too, (3) RECOVERY from the
--     committed booking itself: the 15-minute worker and each player's own count read (deliver_my_notices).
--   * NO HISTORICAL NOTICES: confirmation_baseline records every booking already confirmed when 0123 is applied; those
--     never get one. A hold confirmed later is not in the baseline and gets one.
--   * CONCURRENT CANCELLATION (Paul, 6 Dec): recovery handles ONE booking per transaction. It takes the booking row FOR
--     NO KEY UPDATE with SKIP LOCKED, then re-reads its status under that lock. That lock conflicts with every writer of
--     a booking (cancel and move take FOR UPDATE; a plain status UPDATE takes NO KEY UPDATE) and with another recovery
--     run, but NOT with the KEY SHARE that foreign keys take (payments, notifications and games referencing the booking
--     are never held up). So recovery either runs entirely before a cancellation (the confirmation was true then, and
--     precedes it) or skips the booking; two recovery runs never work on the same booking. A cancellation that starts
--     meanwhile waits for that transaction: one short call from the worker, or the player's own count read (the lock
--     lives until the ENCLOSING transaction ends; review 7 Dec 10.4, measured in c0123 C16). Recovery itself never
--     waits on a row (SKIP LOCKED; lock_timeout 100ms per acquisition for the profile). A function-level
--     statement_timeout would NOT bound it (the timer is armed when the caller's statement starts; review 10.5): the
--     caller's own limit applies (PostgREST: the role's statement_timeout; the worker: its own request timeout).
--   * NOTHING SILENT (review 10.1, 10.3): a booking recovery cannot confirm any more (it started, or is past the 14-day
--     window) is recorded in confirmation_missed and reported by the worker; a candidate that fails is backed off
--     (confirmation_recovery_backoff) so it never blocks the others.
--   * NEVER TOUCHES MONEY OR BOOKINGS: recovery and queue delivery only read bookings (holding the row lock above for
--     their one short transaction) and write booking_confirmations and notifications. The queue's delivery of a
--     confirmation takes the same row lock, NOWAIT (a busy booking is retried at the next run).
-- Undo: supabase/rollback/0123_down.sql.

-- No booking may commit between the baseline (below) and the new trigger: a booking committed in that gap would be in
-- neither (recovery would confirm it, correctly), but a hold confirmed by someone else in that gap would ALSO get 0119's
-- old confirmation, then a second one from recovery. Holding bookings for the few statements of this migration closes
-- the gap (writers wait; nothing is refused). The lock is released at commit.
-- Bounded: the lock is requested with lock_timeout 5s. Behind a long booking transaction the migration fails and
-- changes nothing (one transaction), instead of making every new booking wait (review 7 Dec 10.9; procedure in
-- docs/release/0123-APPLY.md). Held only for this migration's statements (measured: under 1 s at staging size).
set local lock_timeout = '5s';
lock table bookings in share row exclusive mode;
set local lock_timeout = '0';

-- First installation or a re-application? Only the FIRST installation records the baseline (review 10.8): a re-run
-- must never turn an owed confirmation into a "historical" one. After the undo (0123_down drops the tables) a new
-- installation is a first installation again (documented there).
create temp table c0123_install on commit drop as select to_regclass('public.booking_confirmations') is null as first;

-- ------------------------------------------------------------------------------------------------------- tables
create table if not exists booking_confirmations (
  booking_id uuid primary key,                       -- no foreign key: a ledger insert never waits for the booking row
  created_at timestamptz not null default clock_timestamp(),   -- the moment it was written (not its transaction's start)
  via        text not null check (via in ('commit', 'outbox', 'recovery'))
);
alter table booking_confirmations enable row level security;   -- no policy: definer functions only
revoke all on booking_confirmations from public, anon, authenticated;
grant select on booking_confirmations to service_role;   -- the worker's "is 0123 here?" probe (counts only)

create table if not exists confirmation_baseline (booking_id uuid primary key);
alter table confirmation_baseline enable row level security;
revoke all on confirmation_baseline from public, anon, authenticated;
insert into confirmation_baseline (booking_id)
select id from bookings where status = 'confirmed' and (select first from c0123_install)
on conflict do nothing;

-- recovery bookkeeping (review 10.1, 10.3): a failing candidate is retried later, never first in line; a booking that
-- can no longer be confirmed is recorded once and reported
create table if not exists confirmation_recovery_backoff (
  booking_id uuid primary key,
  attempts   int not null default 1,
  next_at    timestamptz not null
);
alter table confirmation_recovery_backoff enable row level security;
revoke all on confirmation_recovery_backoff from public, anon, authenticated;
create table if not exists confirmation_missed (
  booking_id uuid primary key,
  noted_at   timestamptz not null default now(),
  reason     text not null check (reason in ('started', 'past_window'))
);
alter table confirmation_missed enable row level security;
revoke all on confirmation_missed from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------- text
create or replace function confirmation_money(p_amount numeric, p_currency text) returns text
language sql immutable set search_path = public as $$
  select case when upper(coalesce(p_currency, 'USD')) = 'USD' then '$' else upper(p_currency) || ' ' end
      || case when p_amount = trunc(p_amount) then trunc(p_amount)::text else to_char(p_amount, 'FM999999990.00') end
$$;
revoke all on function confirmation_money(numeric, text) from public, anon, authenticated;

-- "Your booking at Batroun Padel, Padel 1, Sat 12 Dec, 18:00–19:00 is confirmed. Pay $20 at the club."
create or replace function booking_confirmation_text(p_booking uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare b bookings%rowtype; club text; tz text; court text; p payments%rowtype; line text;
begin
  select * into b from bookings where id = p_booking;
  select c.name, coalesce(c.timezone, 'Asia/Beirut') into club, tz from clubs c where c.id = b.club_id;
  select ct.name into court from courts ct where ct.id = b.court_id;
  select * into p from payments where booking_id = p_booking;
  if p.id is null then
    line := case when b.price_usd is null or b.price_usd = 0 then '' else 'Pay ' || confirmation_money(b.price_usd, b.currency) || ' at the club.' end;
  elsif p.kind = 'fee_only' and p.status = 'paid' then
    line := 'Service fee ' || confirmation_money(p.fee_usd, p.currency) || ' paid'
         || case when coalesce(b.price_usd, 0) > 0 then '; pay ' || confirmation_money(b.price_usd, b.currency) || ' at the club.' else '.' end;
  elsif p.kind = 'fee_only' then
    -- the fee is not (or no longer) paid: never say it was (review 10.7); the court price is still due at the club
    line := case when coalesce(b.price_usd, 0) > 0 then 'Pay ' || confirmation_money(b.price_usd, b.currency) || ' at the club.' else '' end;
  elsif p.status = 'paid' then
    line := 'Paid ' || confirmation_money(p.total_usd, p.currency) || case when p.provider = 'simulated' then ' (demo payment).' else '.' end;
  else
    line := '';
  end if;
  return 'Your booking at ' || coalesce(club, 'the club') || coalesce(', ' || court, '') || ', '
      || to_char(b.start_at at time zone tz, 'Dy DD Mon, HH24:MI') || '–' || to_char(b.end_at at time zone tz, 'HH24:MI')
      || ' is confirmed.' || case when coalesce(line, '') = '' then '' else ' ' || line end;
end $$;
revoke all on function booking_confirmation_text(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------- the one writer
-- Ledger row + notice, together. Returns: created | exists | not_confirmed | no_recipient | closing | baseline.
-- Raises on a busy row (55P03) or any other fault, so the CALLER decides: the trigger queues, delivery retries,
-- recovery skips. Never waits: the recipient's profile is locked NOWAIT (the 0119 rule) and callers run with a short
-- lock_timeout.
create or replace function confirm_booking_notice(p_booking uuid, p_via text) returns text
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; inserted uuid;
begin
  select * into b from bookings where id = p_booking;
  if not found or b.player_id is null then return 'no_recipient'; end if;
  if b.status <> 'confirmed' then return 'not_confirmed'; end if;
  if exists (select 1 from confirmation_baseline where booking_id = p_booking) then return 'baseline'; end if;
  if exists (select 1 from account_deletions d where d.subject_id = b.player_id and d.status not in ('done', 'cancelled')) then return 'closing'; end if;
  perform 1 from profiles where id = b.player_id for key share nowait;
  insert into booking_confirmations (booking_id, via) values (p_booking, p_via)
  on conflict (booking_id) do nothing
  returning booking_id into inserted;
  if inserted is null then return 'exists'; end if;
  insert into notifications (profile_id, kind, match_id, booking_id, actor_id, body)
  values (b.player_id, 'booking_confirmed', null, p_booking, null, booking_confirmation_text(p_booking));
  return 'created';
end $$;
revoke all on function confirm_booking_notice(uuid, text) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------- path 1: at commit
-- Fires at COMMIT of the transaction that made the booking confirmed (inserted confirmed, or pending -> confirmed). It
-- re-reads the booking: confirmed and cancelled in one transaction gets nothing. Never fails the booking: any fault
-- queues the confirmation (path 2); a fault while queuing is recorded, and recovery (path 3) covers it.
create or replace function booking_confirmation_at_commit() returns trigger
language plpgsql security definer set search_path = public set lock_timeout = '100ms' as $$
declare outcome text;
begin
  begin
    outcome := confirm_booking_notice(new.id, 'commit');
  exception when others then
    begin
      insert into notice_outbox (source, profile_id, booking_id, kind, actor_id, last_sqlstate)
      select 'booking', b.player_id, b.id, 'booking_confirmed', null, sqlstate from bookings b where b.id = new.id and b.player_id is not null;
    exception when others then
      perform record_notice_failure('booking_confirmation_at_commit', 'booking_confirmed', sqlstate);
    end;
  end;
  return null;
end $$;
revoke all on function booking_confirmation_at_commit() from public, anon, authenticated;

drop trigger if exists bookings_confirmation on bookings;
create constraint trigger bookings_confirmation
  after insert or update of status on bookings
  deferrable initially deferred
  for each row when (new.status = 'confirmed' and new.player_id is not null)
  execute function booking_confirmation_at_commit();

-- 0119's notify_booking_player, without its pending -> confirmed branch: confirmations are 0123's alone now (they used
-- to be written only for a hold confirmed by someone else). Cancellation and change notices are unchanged.
create or replace function notify_booking_player() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text; actor uuid := auth.uid();
begin
  if new.player_id is null or actor is not distinct from new.player_id then return null; end if;   -- own action
  if old.status = 'confirmed' and new.status = 'cancelled' then k := 'booking_cancelled';
  elsif old.status = 'confirmed' and new.status = 'confirmed'
        and (new.start_at <> old.start_at or new.end_at <> old.end_at or new.court_id is distinct from old.court_id) then k := 'booking_changed';
  else return null;
  end if;

  begin
    if exists (select 1 from matches where booking_id = new.id and status <> 'cancelled') then return null; end if;
    if exists (select 1 from account_deletions d where d.subject_id = new.player_id and d.status not in ('done', 'cancelled')) then return null; end if;
    -- lock order (stress_m12 X10, 5 Dec): never wait for a profile row while this transaction holds court locks
    perform 1 from profiles where id = new.player_id for key share nowait;
    if actor is not null then
      begin
        perform 1 from profiles where id = actor for key share nowait;
      exception when lock_not_available then actor := null;
      end;
    end if;
    perform put_booking_notice(new.player_id, k, new.id, actor, booking_notice_text(k, new.club_id, new.start_at));
  exception when others then
    -- not written now: queue it (no profile foreign key, so this never waits); lost only if queuing fails too
    begin
      insert into notice_outbox (profile_id, booking_id, kind, actor_id, last_sqlstate)
      values (new.player_id, new.id, k, auth.uid(), sqlstate);
    exception when others then
      perform record_notice_failure('notify_booking_player', k, sqlstate);
    end;
  end;
  return null;
end $$;
revoke all on function notify_booking_player() from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------- path 2: the queue
-- 0121's notice_outbox_try with ONE change: a queued confirmation is delivered through confirm_booking_notice only. The
-- generic "a later notice supersedes it" rule does not apply to it: a later change notice must not cancel the
-- confirmation (its ledger would then never be written).
create or replace function notice_outbox_try(r notice_outbox) returns text
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; act uuid := r.actor_id; org uuid; outcome text;
begin
  if r.source = 'booking' and r.kind = 'booking_confirmed' then
    perform 1 from bookings where id = r.booking_id for no key update nowait;   -- busy (being changed): raise, retried later
    outcome := confirm_booking_notice(r.booking_id, 'outbox');
    return case outcome when 'created' then 'delivered' when 'exists' then 'superseded' when 'not_confirmed' then 'superseded'
                        when 'baseline' then 'superseded' else 'dropped' end;
  end if;
  if r.source = 'notice' then
    perform 1 from profiles where id = r.profile_id for key share nowait;
    if not found then return 'dropped'; end if;
    if exists (select 1 from account_deletions d where d.subject_id in (r.profile_id, r.actor_id) and d.status <> 'cancelled') then return 'dropped'; end if;
    if r.match_id is not null then
      select organizer_id into org from matches where id = r.match_id for key share nowait;
      if not found then return 'dropped'; end if;
      if exists (select 1 from account_deletions d where d.subject_id = org and d.status <> 'cancelled') then return 'dropped'; end if;
      -- a request the organiser can no longer act on, or a waiting-list notice to someone no longer waiting, would
      -- mislead: the later decision (accepted, declined, left) has its own notice
      if r.kind = 'join_request' and not exists (select 1 from match_players mp where mp.match_id = r.match_id and mp.profile_id = r.actor_id and mp.status = 'pending') then
        return 'superseded';
      end if;
      if r.kind = 'match_full_waiting' and not exists (select 1 from match_players mp where mp.match_id = r.match_id and mp.profile_id = r.profile_id and mp.status = 'pending') then
        return 'superseded';
      end if;
    end if;
    if act is not null then
      begin
        perform 1 from profiles where id = act for key share nowait;
        if not found then act := null; end if;
      exception when lock_not_available then act := null;
      end;
    end if;
    insert into notifications (profile_id, kind, match_id, actor_id, body, text_free)
    values (r.profile_id, r.kind, r.match_id, act, r.body, r.text_free);
    return 'delivered';
  end if;
  select * into b from bookings where id = r.booking_id for share nowait;
  if not found or b.player_id is distinct from r.profile_id then return 'dropped'; end if;
  perform 1 from profiles where id = r.profile_id for key share nowait;
  if not found then return 'dropped'; end if;
  if exists (select 1 from account_deletions d where d.subject_id = r.profile_id and d.status not in ('done', 'cancelled')) then return 'dropped'; end if;
  if exists (select 1 from notice_outbox o where o.source = 'booking' and o.booking_id = r.booking_id and o.profile_id = r.profile_id and o.id > r.id and o.kind <> 'booking_confirmed') then return 'superseded'; end if;
  if exists (select 1 from notifications n where n.profile_id = r.profile_id and n.booking_id = r.booking_id and n.created_at > r.created_at and n.kind <> 'booking_confirmed') then return 'superseded'; end if;
  if (r.kind = 'booking_cancelled' and b.status <> 'cancelled') or (r.kind <> 'booking_cancelled' and b.status <> 'confirmed') then return 'superseded'; end if;
  if exists (select 1 from matches where booking_id = b.id and status <> 'cancelled') then return 'dropped'; end if;
  if act is not null then
    begin
      perform 1 from profiles where id = act for key share nowait;
      if not found then act := null; end if;
    exception when lock_not_available then act := null;
    end;
  end if;
  perform put_booking_notice(r.profile_id, r.kind, b.id, act, booking_notice_text(r.kind, b.club_id, b.start_at));
  return 'delivered';
end $$;
revoke all on function notice_outbox_try(notice_outbox) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------- path 3: recovery
-- ONE booking per call (each call is its own short transaction). Returns the booking confirmed, or null when there is
-- nothing to recover now. p_profile: only that player's bookings (the player's own count read). Owed = confirmed now,
-- a player, starts in the future, created in the last 14 days and over 2 minutes ago (the commit and queue paths go
-- first), no ledger row, not in the baseline, no pending queued confirmation, the player's account not closing.
-- The one definition of "owed" beyond the booking's own columns, shared by recovery and the health check so the two
-- never disagree: no ledger row, not in the baseline, no confirmation waiting in the queue, the account not closing.
create or replace function confirmation_owed(p_booking uuid, p_player uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from booking_confirmations c where c.booking_id = p_booking)
     and not exists (select 1 from confirmation_baseline z where z.booking_id = p_booking)
     and not exists (select 1 from notice_outbox o where o.source = 'booking' and o.booking_id = p_booking and o.kind = 'booking_confirmed' and o.status = 'pending')
     and not exists (select 1 from account_deletions d where d.subject_id = p_player and d.status not in ('done', 'cancelled'))
$$;
revoke all on function confirmation_owed(uuid, uuid) from public, anon, authenticated;

create or replace function recover_booking_confirmation(p_profile uuid default null) returns uuid
language plpgsql security definer set search_path = public set lock_timeout = '100ms' as $$
declare v uuid; outcome text; tries int := 0;
begin
  loop
    tries := tries + 1;
    exit when tries > 5;                    -- bounded: at most 5 candidates per call
    v := null;
    select b.id into v
      from bookings b
     where b.status = 'confirmed' and b.player_id is not null and (p_profile is null or b.player_id = p_profile)
       and b.start_at > now() and b.created_at > now() - interval '14 days' and b.created_at < now() - interval '2 minutes'
       and confirmation_owed(b.id, b.player_id)
       and not exists (select 1 from confirmation_recovery_backoff k where k.booking_id = b.id and k.next_at > now())
     order by b.created_at
     limit 1
     for no key update of b skip locked;    -- busy (being cancelled, moved, paid, or recovered by another run): later
    if v is null then return null; end if;
    begin
      outcome := confirm_booking_notice(v, 'recovery');   -- re-reads the status under the lock just taken
    exception when others then
      perform record_notice_failure('recover_booking_confirmation', 'booking_confirmed', sqlstate);
      -- this one waits (1, 5, 15, 60 min ...); the next candidate is tried now (review 10.3: no starvation)
      insert into confirmation_recovery_backoff as k (booking_id, attempts, next_at) values (v, 1, now() + interval '1 minute')
      on conflict (booking_id) do update set attempts = k.attempts + 1,
        next_at = now() + (array[interval '1 minute', interval '5 minutes', interval '15 minutes', interval '60 minutes'])[least(k.attempts + 1, 4)];
      continue;
    end;
    if outcome = 'created' then
      delete from confirmation_recovery_backoff where booking_id = v;
      return v;
    end if;
  end loop;
  return null;
end $$;
revoke all on function recover_booking_confirmation(uuid) from public, anon, authenticated;
grant execute on function recover_booking_confirmation(uuid) to service_role;

-- 0121's deliver_my_notices, plus one recovery of the caller's OWN owed confirmation (at most one per count read).
create or replace function deliver_my_notices() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from notice_outbox where profile_id = auth.uid() and status = 'pending' and next_attempt_at <= now()) then
    begin
      perform deliver_pending_notices(20, auth.uid());
    exception when others then null;   -- the scheduled run delivers it; the health check shows a backlog
    end;
  end if;
  if auth.uid() is not null then
    begin
      perform recover_booking_confirmation(auth.uid());
    exception when others then null;   -- the scheduled worker recovers it; the health check shows it
    end;
  end if;
end $$;

-- ------------------------------------------------------------------------------------------------------- health (admin)
drop function if exists booking_confirmation_health();
create or replace function booking_confirmation_health(out recovered_24h int, out queued_pending int, out owed_now int,
                                                       out backing_off int, out missed_7d int)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin() then raise exception 'forbidden'; end if;
  select count(*) into recovered_24h from booking_confirmations where via = 'recovery' and created_at > now() - interval '24 hours';
  select count(*) into queued_pending from notice_outbox where source = 'booking' and kind = 'booking_confirmed' and status = 'pending';
  select count(*) into owed_now from bookings b
   where b.status = 'confirmed' and b.player_id is not null and b.start_at > now() and b.created_at > now() - interval '14 days'
     and b.created_at < now() - interval '2 minutes' and confirmation_owed(b.id, b.player_id);
  select count(*) into backing_off from confirmation_recovery_backoff where next_at > now();
  select count(*) into missed_7d from confirmation_missed where noted_at > now() - interval '7 days';
end $$;
revoke all on function booking_confirmation_health() from public, anon;
grant execute on function booking_confirmation_health() to authenticated, service_role;

-- Bookings that were owed a confirmation and can no longer get one (they started, or are past the 14-day window):
-- recorded once, so the worker reports each exactly once (review 10.1). Never sends anything: a confirmation of a
-- booking that already started would mislead. Returns how many were newly recorded.
create or replace function note_missed_confirmations() returns int
language plpgsql security definer set search_path = public set lock_timeout = '100ms' as $$
declare n int;
begin
  insert into confirmation_missed (booking_id, reason)
  select b.id, case when b.start_at <= now() then 'started' else 'past_window' end
    from bookings b
   where b.status = 'confirmed' and b.player_id is not null
     and b.created_at > now() - interval '30 days' and b.created_at < now() - interval '2 minutes'
     and (b.start_at <= now() or b.created_at <= now() - interval '14 days')
     and confirmation_owed(b.id, b.player_id)
  on conflict (booking_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function note_missed_confirmations() from public, anon, authenticated;
grant execute on function note_missed_confirmations() to service_role;
