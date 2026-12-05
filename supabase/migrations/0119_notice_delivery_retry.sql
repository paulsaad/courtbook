-- 0119 (5 Dec, Paul: booking safety AND notice reliability): a booking notice that cannot be written at once is kept and
-- delivered automatically later, exactly once. Re-runnable (run.sh re-applies every migration from 0041).
-- Contract: docs/notifications/CONTRACT.md ("Delivery and retry"). Checks: supabase/live/notices_0119_preflight.sql and
-- _postcheck.sql. Undo: supabase/rollback/0119_down.sql (refused while a notice is still waiting).
--
-- Why: 0115's trigger takes the player's profile lock WITHOUT waiting (the lock-order fix for the stress_m12 deadlock).
-- When that row is busy, the notice used to be skipped. Now it is queued instead, with no foreign key on the profile
-- (so queuing never waits for a lock either), and delivered later by deliver_pending_notices.
--
-- Rules:
--   * The booking change never waits for, and is never undone by, a notice: the trigger writes the notice directly when
--     it can, queues it when it cannot, and only if queuing also fails records a lost notice (notice_failures; the
--     health check STOPs on it).
--   * Automatic retry: the deletion worker's schedule (every 15 min) calls deliver_pending_notices; a player's own
--     unread_notice_count() also delivers that player's waiting notices first (the bell is current when they look).
--   * Exactly once: each waiting row is taken FOR UPDATE SKIP LOCKED (concurrent runs never take the same row) and its
--     status changes in the same transaction as the notice; the notice itself is the same upsert as the trigger's
--     (an unread notice of the same kind for the same booking is refreshed, not repeated).
--   * Current state wins: the text is built at delivery from the booking as it is then. An event is superseded when a
--     later event for the same booking exists (queued or written), or the booking no longer is in the state the event
--     describes. It is dropped when the booking is gone, belongs to someone else, is now linked to a game (the game's
--     own notice covers it), or the player's account is gone or closing.
--   * No waiting in delivery either: booking (FOR SHARE) and profile (FOR KEY SHARE) locks are NOWAIT; a busy row is
--     retried later (1, 2, 4 ... 60 minutes). After 10 attempts the row is 'failed': admins get one in-app notice, the
--     worker reports it to Sentry, and the health check STOPs.
--   * Privacy: the queue holds ids, the kind and the time only (no text). It has RLS and no client grants. The actor id
--     is cleared when a row is finished; finished rows are deleted after 30 days.

create table if not exists notice_outbox (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),            -- the event's transaction time
  profile_id      uuid not null,                                 -- deliberately NO foreign key: queuing must never wait
  booking_id      uuid not null references bookings(id) on delete cascade,   -- this transaction already holds the booking
  kind            text not null check (kind in ('booking_cancelled', 'booking_changed', 'booking_confirmed')),
  actor_id        uuid,                                          -- no foreign key either; checked at delivery
  status          text not null default 'pending' check (status in ('pending', 'delivered', 'superseded', 'dropped', 'failed')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_sqlstate   text,
  done_at         timestamptz
);
create index if not exists notice_outbox_due_idx on notice_outbox (next_attempt_at) where status = 'pending';
create index if not exists notice_outbox_profile_idx on notice_outbox (profile_id) where status = 'pending';
create index if not exists notice_outbox_booking_idx on notice_outbox (booking_id, profile_id);
alter table notice_outbox enable row level security;   -- no policy: definer functions and the checks only
revoke all on notice_outbox from public, anon, authenticated;

-- The booking notice's text, one place for the trigger and the retry.
create or replace function booking_notice_text(p_kind text, p_club uuid, p_start timestamptz) returns text
language plpgsql stable security definer set search_path = public as $$
declare club text; tz text; at text;
begin
  select c.name, coalesce(c.timezone, 'Asia/Beirut') into club, tz from clubs c where c.id = p_club;
  at := to_char(p_start at time zone coalesce(tz, 'Asia/Beirut'), 'Dy DD Mon, HH24:MI');
  return case p_kind
    when 'booking_cancelled' then coalesce(club, 'The club') || ' cancelled your booking for ' || at || '.'
    when 'booking_changed'   then coalesce(club, 'The club') || ' changed your booking: it is now ' || at || '.'
    else 'Your booking at ' || coalesce(club, 'the club') || ' for ' || at || ' is confirmed.' end;
end $$;
revoke all on function booking_notice_text(text, uuid, timestamptz) from public, anon, authenticated;

-- Write or refresh the notice (the dedup rule of 0115: one unread notice per kind and booking).
create or replace function put_booking_notice(p_profile uuid, p_kind text, p_booking uuid, p_actor uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update notifications set body = p_body, created_at = now()
   where profile_id = p_profile and booking_id = p_booking and kind = p_kind and read_at is null;
  if not found then
    insert into notifications (profile_id, kind, match_id, booking_id, actor_id, body)
    values (p_profile, p_kind, null, p_booking, p_actor, p_body);
  end if;
end $$;
revoke all on function put_booking_notice(uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- 0115's trigger, now queuing instead of skipping. The event's kind is decided first, from the row change alone.
create or replace function notify_booking_player() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text; actor uuid := auth.uid();
begin
  if new.player_id is null or actor is not distinct from new.player_id then return null; end if;   -- own action
  if old.status = 'confirmed' and new.status = 'cancelled' then k := 'booking_cancelled';
  elsif old.status = 'confirmed' and new.status = 'confirmed'
        and (new.start_at <> old.start_at or new.end_at <> old.end_at or new.court_id is distinct from old.court_id) then k := 'booking_changed';
  elsif old.status = 'pending' and new.status = 'confirmed' then k := 'booking_confirmed';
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

-- 0115's platform-fault rule, extended to a queued generic notice: the platform notice is the only one.
create or replace function platform_fault_notice_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    delete from notifications where booking_id = new.booking_id and kind = 'booking_cancelled' and created_at = now();
    update notice_outbox set status = 'superseded', done_at = now(), actor_id = null
     where booking_id = new.booking_id and kind = 'booking_cancelled' and status = 'pending' and created_at = now();
  exception when others then
    perform record_notice_failure('platform_fault_notice_only', 'booking_cancelled', sqlstate);
  end;
  return null;
end $$;
revoke all on function platform_fault_notice_only() from public, anon, authenticated;

-- One attempt for one queued event. Returns delivered, superseded or dropped; raises (caught by the caller) to retry.
create or replace function notice_outbox_try(r notice_outbox) returns text
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; act uuid := r.actor_id;
begin
  select * into b from bookings where id = r.booking_id for share nowait;   -- waits for no booking change: retried
  if not found or b.player_id is distinct from r.profile_id then return 'dropped'; end if;
  perform 1 from profiles where id = r.profile_id for key share nowait;
  if not found then return 'dropped'; end if;
  if exists (select 1 from account_deletions d where d.subject_id = r.profile_id and d.status not in ('done', 'cancelled')) then return 'dropped'; end if;
  if exists (select 1 from notice_outbox o where o.booking_id = r.booking_id and o.profile_id = r.profile_id and o.id > r.id) then return 'superseded'; end if;
  if exists (select 1 from notifications n where n.profile_id = r.profile_id and n.booking_id = r.booking_id and n.created_at > r.created_at) then return 'superseded'; end if;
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

-- The retry. Service role (the worker) only; p_profile limits it to one player's queue (unread_notice_count below).
create or replace function deliver_pending_notices(p_limit int default 100, p_profile uuid default null)
returns table (delivered int, superseded int, dropped int, retrying int, failed int, waiting int, oldest_waiting_minutes int)
language plpgsql security definer set search_path = public as $$
declare r notice_outbox%rowtype; outcome text; st text; newly_failed int := 0;
begin
  delivered := 0; superseded := 0; dropped := 0; retrying := 0; failed := 0;
  for r in select * from notice_outbox o
            where o.status = 'pending' and o.next_attempt_at <= now() and (p_profile is null or o.profile_id = p_profile)
            order by o.id limit greatest(1, least(coalesce(p_limit, 100), 500))
            for update skip locked loop
    st := null;
    begin
      outcome := notice_outbox_try(r);
    exception when others then
      outcome := 'retry'; st := sqlstate;
    end;
    if outcome = 'retry' then
      if r.attempts + 1 >= 10 then
        update notice_outbox set status = 'failed', attempts = attempts + 1, last_sqlstate = coalesce(st, last_sqlstate), done_at = now() where id = r.id;
        failed := failed + 1; newly_failed := newly_failed + 1;
      else
        update notice_outbox set attempts = attempts + 1, last_sqlstate = coalesce(st, last_sqlstate),
               next_attempt_at = now() + least(interval '60 minutes', interval '1 minute' * power(2, r.attempts)) where id = r.id;
        retrying := retrying + 1;
      end if;
    else
      update notice_outbox set status = outcome, attempts = attempts + 1, done_at = now(), actor_id = null where id = r.id;
      if outcome = 'delivered' then delivered := delivered + 1;
      elsif outcome = 'superseded' then superseded := superseded + 1;
      else dropped := dropped + 1; end if;
    end if;
  end loop;

  if p_profile is null then
    -- admins are told once (one unread notice at a time) when a notice could not be delivered after every attempt
    if newly_failed > 0 then
      begin
        insert into notifications (profile_id, kind, match_id, body, text_free)
        select a.id, 'notice_delivery_failed', null,
               'A booking notice could not be delivered after 10 attempts. Run the notices health check.', true
          from profiles a
         where 'admin' = any (a.roles)
           and not exists (select 1 from notifications n where n.profile_id = a.id and n.kind = 'notice_delivery_failed' and n.read_at is null);
      exception when others then
        perform record_notice_failure('deliver_pending_notices', 'notice_delivery_failed', sqlstate);
      end;
    end if;
    delete from notice_outbox where status <> 'pending' and done_at < now() - interval '30 days';
  end if;
  select count(*)::int, coalesce(extract(epoch from now() - min(created_at))::int / 60, 0)
    into waiting, oldest_waiting_minutes from notice_outbox where status = 'pending';
  return next;
end $$;
revoke all on function deliver_pending_notices(int, uuid) from public, anon, authenticated;
grant execute on function deliver_pending_notices(int, uuid) to service_role;

-- 0115's authoritative count, now delivering the player's own waiting notices first (volatile: it may write). A
-- failure there never stops the count. Same name, arguments and result, so callers do not change.
create or replace function unread_notice_count() returns int
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is not null and exists (select 1 from notice_outbox where profile_id = me and status = 'pending' and next_attempt_at <= now()) then
    begin
      perform deliver_pending_notices(20, me);
    exception when others then null;   -- the scheduled run delivers it; the health check shows a backlog
    end;
  end if;
  select count(*)::int into n from notifications where profile_id = me and read_at is null;
  return coalesce(n, 0);
end $$;
revoke all on function unread_notice_count() from public, anon;
grant execute on function unread_notice_count() to authenticated;
