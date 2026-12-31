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
--   * No waiting anywhere on the notice path (review 5 Dec, finding 3): booking (FOR SHARE), profile (FOR KEY SHARE) and
--     the existing unread notice row (FOR UPDATE) are all taken NOWAIT, in the trigger and in delivery; notices have no
--     unique index, so an insert never waits for another row. A busy row is retried later (1, 2, 4 ... 60 minutes).
--   * Never given up (review 5 Dec, finding 1): a notice is retried until it is delivered, legitimately superseded or
--     dropped, or an admin resolves it explicitly. After 10 attempts it is ESCALATED (still retried hourly): every admin
--     gets one in-app notice, the worker reports it to Sentry on every run while any is escalated, and the health check
--     STOPs. Escalation is recorded whichever path made the attempt (scheduled worker or a player's own count:
--     finding 2), and an admin alert that could not be written is retried until it is.
--   * Recovery (admins, protected, idempotent): escalated_notices() lists them without personal details;
--     retry_notice_now(id) makes one (or all escalated) due at once; resolve_notice(id, reason) closes an escalated one
--     with a recorded reason. Nothing else ever closes a pending notice: retention deletes finished rows only, and the
--     undo refuses while any notice is pending.
--   * Privacy: the queue holds ids, the kind, the time and SQLSTATE only (no text). It has RLS and no client grants. The
--     actor id is cleared when a row is finished; finished rows are deleted after 30 days.

create table if not exists notice_outbox (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),            -- the event's transaction time
  tx              bigint not null default txid_current(),        -- the event's transaction (platform-fault rule)
  source          text not null default 'booking' check (source in ('booking', 'notice')),
  profile_id      uuid not null,                                 -- deliberately NO foreign key: queuing must never wait
  booking_id      uuid references bookings(id) on delete cascade,   -- 'booking' only; this transaction already holds the booking
  match_id        uuid,                                          -- 'notice' only; no foreign key (checked at delivery)
  kind            text not null,
  actor_id        uuid,                                          -- no foreign key either; checked at delivery
  body            text,                                          -- 'notice' only (game notices carry fixed texts); cleared when finished
  text_free       boolean not null default false,
  status          text not null default 'pending' check (status in ('pending', 'delivered', 'superseded', 'dropped', 'resolved')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_sqlstate   text,
  escalated_at    timestamptz,                                   -- 10 attempts reached; still retried
  alerted_at      timestamptz,                                   -- the admins' in-app notice was written
  resolution      text check (resolution in ('club_told_player', 'not_needed', 'other')),
  resolved_by     uuid,                                          -- the admin (no foreign key: kept if that account goes)
  done_at         timestamptz,
  check ((status = 'resolved') = (resolution is not null)),
  check (source <> 'booking' or (booking_id is not null and kind in ('booking_cancelled', 'booking_changed', 'booking_confirmed'))),
  check (source <> 'notice' or status <> 'pending' or body is not null)
);
create index if not exists notice_outbox_due_idx on notice_outbox (next_attempt_at) where status = 'pending';
create index if not exists notice_outbox_profile_idx on notice_outbox (profile_id) where status = 'pending';
create index if not exists notice_outbox_booking_idx on notice_outbox (booking_id, profile_id);
alter table notice_outbox enable row level security;   -- no policy: definer functions and the checks only
revoke all on notice_outbox from public, anon, authenticated;
grant select on notice_outbox to service_role;          -- the worker's "is 0119 here?" probe (counts only)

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

-- Write or refresh the notice (the dedup rule of 0115: one unread notice per kind and booking). Never waits: the unread
-- row is locked NOWAIT (a player marking it read, or an account closing, holds it only briefly); a busy row raises
-- 55P03, which the trigger turns into a queued notice and delivery into a retry.
create or replace function put_booking_notice(p_profile uuid, p_kind text, p_booking uuid, p_actor uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  select id into nid from notifications
   where profile_id = p_profile and booking_id = p_booking and kind = p_kind and read_at is null
   limit 1 for update nowait;
  if nid is not null then
    update notifications set body = p_body, created_at = now() where id = nid;
  else
    insert into notifications (profile_id, kind, match_id, booking_id, actor_id, body)
    values (p_profile, p_kind, null, p_booking, p_actor, p_body);
  end if;
end $$;
revoke all on function put_booking_notice(uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- Every OTHER notice written inside a booking or game transaction goes through put_notice (review 5 Dec, finding 3):
-- game notices written while the club cancels or moves a game's booking (sync_match_with_booking, on the bookings
-- trigger), the MatchSlot-fault cancellation (admin_platform_fault, via notify), court resolution and the joining
-- notices (notify), and the waiting-list notice. They used to insert directly, so their foreign keys could wait for a
-- player's profile row held FOR UPDATE by that player's own booking (the same cycle as the stress_m12 deadlock). Now the
-- profile, actor and game rows are locked NOWAIT; a busy row queues the notice (source 'notice', with its fixed text)
-- for the same retry. Nothing else about these notices changes: same recipients, kinds, texts and conditions.
create or replace function put_notice(p_profile uuid, p_kind text, p_match uuid, p_actor uuid, p_body text, p_text_free boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare act uuid := p_actor;
begin
  if p_profile is null then return; end if;
  begin
    perform 1 from profiles where id = p_profile for key share nowait;
    if act is not null then
      begin
        perform 1 from profiles where id = act for key share nowait;
      exception when lock_not_available then act := null;
      end;
    end if;
    if p_match is not null then perform 1 from matches where id = p_match for key share nowait; end if;
    insert into notifications (profile_id, kind, match_id, actor_id, body, text_free)
    values (p_profile, p_kind, p_match, act, p_body, coalesce(p_text_free, false));
  exception when others then
    begin
      insert into notice_outbox (source, profile_id, match_id, kind, actor_id, body, text_free, last_sqlstate)
      values ('notice', p_profile, p_match, p_kind, p_actor, p_body, coalesce(p_text_free, false), sqlstate);
    exception when others then
      perform record_notice_failure('put_notice', p_kind, sqlstate);
    end;
  end;
end $$;
revoke all on function put_notice(uuid, text, uuid, uuid, text, boolean) from public, anon, authenticated;

-- 0025's notify, unchanged in meaning (no notice to yourself; none when there is no signed-in actor), now never waiting.
create or replace function notify(p_profile uuid, p_kind text, p_match uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_profile is null or auth.uid() is null or p_profile = auth.uid() then return; end if;
  perform put_notice(p_profile, p_kind, p_match, auth.uid(), p_body);
end $$;

-- 0072's waiting-list notice, through put_notice.
create or replace function notify_waiting(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select profile_id from match_players where match_id = p_match and status = 'pending' loop
    perform put_notice(r.profile_id, 'match_full_waiting', p_match, auth.uid(),
            'The match is full. You''re on the waiting list; the organizer can still add you if a place opens');
  end loop;
end $$;

-- 0072's game side of a booking change (trigger bookings_sync_matches), unchanged except that its notices go through
-- put_notice (no actor, as before).
create or replace function sync_match_with_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record; r record;
begin
  for m in select * from matches where booking_id = new.id and status <> 'cancelled' loop
    if old.status = 'confirmed' and new.status = 'cancelled' then
      if coalesce(m.end_at, m.start_at + interval '3 hours') <= now() then
        -- already played: the record stays; only the link to a cancelled booking goes
        update matches set booking_id = null where id = m.id;
        continue;
      end if;
      update matches set booking_id = null, court_lost_at = now(),
        status = case when m.status = 'open' or m.closed_reason = 'full' then 'closed'::match_status else m.status end,
        closed_reason = case when m.status = 'open' or m.closed_reason = 'full' then 'no_court' else m.closed_reason end,
        closed_at = case when m.status = 'open' or m.closed_reason = 'full' then now() else m.closed_at end
      where id = m.id;
      perform put_notice(m.organizer_id, 'booking_unlinked', m.id, null,
              'The court booking for your match was cancelled. Choose what to do: link another booking, go ahead without one, or cancel the match');
      for r in select mp.profile_id from match_players mp
               where mp.match_id = m.id and mp.status in ('accepted', 'pending') and mp.profile_id <> m.organizer_id loop
        perform put_notice(r.profile_id, 'booking_unlinked', m.id, null,
                'The court booking for this match was cancelled. Joining is paused until the organizer decides');
      end loop;
    elsif new.status = 'confirmed' and (new.start_at <> old.start_at or new.end_at <> old.end_at or new.court_id is distinct from old.court_id) then
      update matches set start_at = new.start_at, end_at = new.end_at where id = m.id;
      for r in select m.organizer_id as pid
               union select mp.profile_id from match_players mp where mp.match_id = m.id and mp.status in ('accepted', 'pending') loop
        perform put_notice(r.pid, 'booking_moved', m.id, null, 'The club moved the court booking for your match — check the new time and court');
      end loop;
    end if;
    -- any other change (no-show, …) leaves the game and its link alone (S18)
  end loop;
  return new;
end $$;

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

-- 0115's platform-fault rule, extended to a queued generic notice: the platform notice is the only one. Only rows this
-- very transaction wrote are touched (the generic notice: created_at = now(); the queued one: tx = this transaction),
-- and they are locked NOWAIT first, so this never waits for another session.
create or replace function platform_fault_notice_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform 1 from notifications where booking_id = new.booking_id and kind = 'booking_cancelled' and created_at = now() for update nowait;
    delete from notifications where booking_id = new.booking_id and kind = 'booking_cancelled' and created_at = now();
    perform 1 from notice_outbox where source = 'booking' and booking_id = new.booking_id and kind = 'booking_cancelled' and status = 'pending' and tx = txid_current() for update nowait;
    update notice_outbox set status = 'superseded', done_at = now(), actor_id = null, body = null
     where source = 'booking' and booking_id = new.booking_id and kind = 'booking_cancelled' and status = 'pending' and tx = txid_current();
  exception when others then
    perform record_notice_failure('platform_fault_notice_only', 'booking_cancelled', sqlstate);
  end;
  return null;
end $$;
revoke all on function platform_fault_notice_only() from public, anon, authenticated;

-- One attempt for one queued event. Returns delivered, superseded or dropped; raises (caught by the caller) to retry.
create or replace function notice_outbox_try(r notice_outbox) returns text
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; act uuid := r.actor_id; org uuid;
begin
  if r.source = 'notice' then
    -- a game notice with its fixed text: delivered as it was meant, unless its people have gone (privacy: a closing
    -- account's name must not reach anyone through a delayed notice) or its game has
    perform 1 from profiles where id = r.profile_id for key share nowait;
    if not found then return 'dropped'; end if;
    if exists (select 1 from account_deletions d where d.subject_id in (r.profile_id, r.actor_id) and d.status <> 'cancelled') then return 'dropped'; end if;
    if r.match_id is not null then
      select organizer_id into org from matches where id = r.match_id for key share nowait;
      if not found then return 'dropped'; end if;
      if exists (select 1 from account_deletions d where d.subject_id = org and d.status <> 'cancelled') then return 'dropped'; end if;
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
  select * into b from bookings where id = r.booking_id for share nowait;   -- waits for no booking change: retried
  if not found or b.player_id is distinct from r.profile_id then return 'dropped'; end if;
  perform 1 from profiles where id = r.profile_id for key share nowait;
  if not found then return 'dropped'; end if;
  if exists (select 1 from account_deletions d where d.subject_id = r.profile_id and d.status not in ('done', 'cancelled')) then return 'dropped'; end if;
  if exists (select 1 from notice_outbox o where o.source = 'booking' and o.booking_id = r.booking_id and o.profile_id = r.profile_id and o.id > r.id) then return 'superseded'; end if;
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

-- Admins are told about escalated notices: one unread in-app notice each at a time. Never waits (admin profile rows are
-- locked NOWAIT); rows stay unalerted, and are tried again on the next attempt by any path, until it is written.
create or replace function notice_alert_admins() returns int
language plpgsql security definer set search_path = public as $$
declare a record; ok boolean := true; n int;
begin
  if not exists (select 1 from notice_outbox where status = 'pending' and escalated_at is not null and alerted_at is null) then return 0; end if;
  -- Never waits (review of #285, finding 1). Only one caller at a time writes the admin notices (so two workers
  -- cannot both find none and both write one); a caller that finds another one doing it leaves its own rows owed
  -- (health H6) for the next run instead of waiting. Lock: transaction advisory lock (ns 'notice_alert_admins').
  if not pg_try_advisory_xact_lock(hashtext('notice_alert_admins')) then return 0; end if;
  for a in select id from profiles where 'admin' = any (roles) loop
    begin
      perform 1 from profiles where id = a.id for key share nowait;
      if not exists (select 1 from notifications n where n.profile_id = a.id and n.kind = 'notice_delivery_failed' and n.read_at is null) then
        insert into notifications (profile_id, kind, match_id, body, text_free)
        values (a.id, 'notice_delivery_failed', null, 'A booking notice still could not be delivered after 10 attempts. Open Notices to retry or resolve it.', true);
      end if;
    exception when others then ok := false;
    end;
  end loop;
  if not ok or not exists (select 1 from profiles where 'admin' = any (roles)) then return 0; end if;
  -- Only rows nobody else holds: a row another worker is processing stays owed and is marked by that worker's own
  -- call (its own locks are not skipped) or by the next run. The old unrestricted UPDATE waited on such rows.
  update notice_outbox set alerted_at = now()
   where id in (select id from notice_outbox
                 where status = 'pending' and escalated_at is not null and alerted_at is null
                 for update skip locked);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function notice_alert_admins() from public, anon, authenticated;

-- The retry. Service role (the worker) only; p_profile limits it to one player's queue (unread_notice_count below).
-- escalated / unalerted are the CURRENT totals (whatever path escalated them), so the worker reports them every run.
drop function if exists deliver_pending_notices(int, uuid);   -- result columns changed while still a draft
create or replace function deliver_pending_notices(p_limit int default 100, p_profile uuid default null)
returns table (delivered int, superseded int, dropped int, retrying int, escalated int, unalerted int, waiting int, oldest_waiting_minutes int)
language plpgsql security definer set search_path = public as $$
declare r notice_outbox%rowtype; outcome text; st text;
begin
  delivered := 0; superseded := 0; dropped := 0; retrying := 0;
  for r in select * from notice_outbox o
            where o.status = 'pending' and o.next_attempt_at <= now() and (p_profile is null or o.profile_id = p_profile)
            order by o.id limit greatest(0, least(coalesce(p_limit, 100), 500))   -- 0: totals only
            for update skip locked loop
    st := null;
    begin
      outcome := notice_outbox_try(r);
    exception when others then
      outcome := 'retry'; st := sqlstate;
    end;
    if outcome = 'retry' then
      update notice_outbox set attempts = attempts + 1, last_sqlstate = coalesce(st, last_sqlstate),
             next_attempt_at = now() + least(interval '60 minutes', interval '1 minute' * power(2, least(r.attempts, 10))),
             escalated_at = case when r.attempts + 1 >= 10 then coalesce(escalated_at, now()) else escalated_at end
       where id = r.id;
      retrying := retrying + 1;
    else
      update notice_outbox set status = outcome, attempts = attempts + 1, done_at = now(), actor_id = null, body = null where id = r.id;
      if outcome = 'delivered' then delivered := delivered + 1;
      elsif outcome = 'superseded' then superseded := superseded + 1;
      else dropped := dropped + 1; end if;
    end if;
  end loop;

  begin
    perform notice_alert_admins();   -- whichever path escalated a notice (finding 2)
  exception when others then
    perform record_notice_failure('notice_alert_admins', 'notice_delivery_failed', sqlstate);
  end;
  if p_profile is null then
    -- retention: FINISHED rows only, never a pending (or escalated) one; rows another session holds are left for later
    delete from notice_outbox where id in (
      select id from notice_outbox where status in ('delivered', 'superseded', 'dropped', 'resolved') and done_at < now() - interval '30 days'
      for update skip locked);
  end if;
  select count(*)::int, count(*) filter (where escalated_at is not null)::int, count(*) filter (where escalated_at is not null and alerted_at is null)::int,
         coalesce(extract(epoch from now() - min(created_at))::int / 60, 0)
    into waiting, escalated, unalerted, oldest_waiting_minutes from notice_outbox where status = 'pending';
  return next;
end $$;
revoke all on function deliver_pending_notices(int, uuid) from public, anon, authenticated;
grant execute on function deliver_pending_notices(int, uuid) to service_role;

-- ---------- recovery (admins only: is_admin(); idempotent; website /admin/notices) ----------
-- What an admin sees: no player name, phone or email; the booking's club and time are enough to call the club.
create or replace function escalated_notices()
returns table (id bigint, kind text, club text, starts_at timestamptz, attempts int, last_sqlstate text, waiting_since timestamptz, escalated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
    select o.id, o.kind, coalesce(c.name, mc.name), coalesce(b.start_at, m.start_at), o.attempts, o.last_sqlstate, o.created_at, o.escalated_at
      from notice_outbox o left join bookings b on b.id = o.booking_id left join clubs c on c.id = b.club_id
      left join matches m on m.id = o.match_id left join clubs mc on mc.id = m.club_id
     where o.status = 'pending' and o.escalated_at is not null
     order by o.escalated_at, o.id;
end $$;
revoke all on function escalated_notices() from public, anon;
grant execute on function escalated_notices() to authenticated;

-- Try again now: one escalated notice (p_id), or every escalated one (null). Returns how many were made due.
create or replace function retry_notice_now(p_id bigint default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  update notice_outbox set next_attempt_at = now()
   where status = 'pending' and escalated_at is not null and (p_id is null or id = p_id) and next_attempt_at > now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function retry_notice_now(bigint) from public, anon;
grant execute on function retry_notice_now(bigint) to authenticated;

-- Close an escalated notice explicitly, with a reason. Admins only (a person decides). True if it closed it now; false
-- if it was already finished (delivered, superseded, dropped or resolved): calling twice changes nothing.
create or replace function resolve_notice(p_id bigint, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare st text; esc timestamptz;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_reason is null or p_reason not in ('club_told_player', 'not_needed', 'other') then raise exception 'bad_reason'; end if;
  select status, escalated_at into st, esc from notice_outbox where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if st <> 'pending' then return false; end if;
  if esc is null then raise exception 'not_escalated'; end if;   -- normal retries are not for a person to stop
  update notice_outbox set status = 'resolved', resolution = p_reason, resolved_by = auth.uid(), done_at = now(), actor_id = null, body = null where id = p_id;
  return true;
end $$;
revoke all on function resolve_notice(bigint, text) from public, anon;
grant execute on function resolve_notice(bigint, text) to authenticated;

-- 0115's authoritative count, now delivering the player's own waiting notices first (volatile: it may write). A
-- failure there never stops the count. Same name, arguments and result, so callers do not change.
create or replace function deliver_my_notices() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from notice_outbox where profile_id = auth.uid() and status = 'pending' and next_attempt_at <= now()) then
    begin
      perform deliver_pending_notices(20, auth.uid());
    exception when others then null;   -- the scheduled run delivers it; the health check shows a backlog
    end;
  end if;
end $$;
revoke all on function deliver_my_notices() from public, anon, authenticated;

create or replace function unread_notice_count() returns int
language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  perform deliver_my_notices();
  select count(*)::int into n from notifications where profile_id = auth.uid() and read_at is null;
  return coalesce(n, 0);
end $$;
revoke all on function unread_notice_count() from public, anon;
grant execute on function unread_notice_count() to authenticated;

-- Paul 5 Dec: the website and the app show two indicators, the Bell (every notice except chat messages) and Messages
-- (chat message notices, one per game while unread). Delivers the caller's waiting notices first, like the count above.
create or replace function unread_notice_counts(out notices int, out messages int) returns record
language plpgsql volatile security definer set search_path = public as $$
begin
  perform deliver_my_notices();
  select count(*) filter (where kind <> 'match_message')::int, count(*) filter (where kind = 'match_message')::int
    into notices, messages from notifications where profile_id = auth.uid() and read_at is null;
  notices := coalesce(notices, 0); messages := coalesce(messages, 0);
end $$;
revoke all on function unread_notice_counts() from public, anon;
grant execute on function unread_notice_counts() to authenticated;

-- With two indicators, opening a game's CHAT clears that game's Messages only; opening the game itself still clears all
-- of that game's notices (0115 mark_notices_read_for). A separate name, not a new argument: PostgREST would find two
-- candidates for { p_match } and refuse the call.
create or replace function mark_messages_read(p_match uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update notifications set read_at = now()
   where profile_id = auth.uid() and read_at is null and match_id = p_match and kind = 'match_message';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function mark_messages_read(uuid) from public, anon;
grant execute on function mark_messages_read(uuid) to authenticated;
