-- 0121 (5-6 Dec, Paul: finish the notification architecture): conversations as the unit of Messages, an atomic chat
-- read-through, version-aware marking of general notices, audited admin recovery, relevance rules for queued game
-- notices, and closing accounts cleared from the notice queue. Builds on 0119. Re-runnable (run.sh re-applies every
-- migration from 0041). Contract: docs/notifications/CONTRACT.md ("Conversations", "Read state"). Checks:
-- supabase/live/conversations_0121_preflight.sql and _postcheck.sql. Undo: supabase/rollback/0121_down.sql.
--
-- Why each part:
--   A. Messages counts unread CONVERSATIONS (10 messages in one game = 1; 10 games = 10). The legacy representation (one
--      unread 'match_message' notice per game) cannot be made exact: while that notice is unread a new message creates
--      none, so a client that marks the notice read can lose the newer message. Unread state is therefore a per-player,
--      per-game CURSOR over a per-game message sequence.
--   B. The sequence is assigned in COMMIT order: every message insert takes its game's head row (upsert) and holds it
--      until commit, so a message with a lower number can never become visible after one with a higher number. A
--      client that has seen number N has seen every message up to N; "read up to N" is exact. The head row is touched
--      only by message inserts (FOR UPDATE) and read-throughs (FOR SHARE): no booking, court, payment or profile lock is
--      ever taken while holding it in the opposite order (lock-order note in CONTRACT.md).
--   C. General notices refreshed in place (0115/0119 booking notices) carry a version (rev): a client marks (id, rev)
--      pairs it displayed; a newer version stays unread.
--   D. Admin Retry now and Resolve are recorded (who, when, which, why).
--   E. Queued game notices that a later state has made misleading are superseded: a join request that is no longer
--      pending, a waiting-list notice to someone no longer waiting. Every other event is delivered as it happened.
--   F. A closing account's queued notices (as recipient, or named as the actor) are dropped at once, without waiting
--      for the worker.
-- Old clients keep working with the legacy notices and calls; what they can and cannot guarantee is in CONTRACT.md.

-- ---------- A/B. message sequence in commit order ----------
alter table match_messages add column if not exists seq bigint;
create table if not exists conversation_heads (
  match_id uuid primary key references matches(id) on delete cascade,
  last_seq bigint not null default 0
);
alter table conversation_heads enable row level security;
revoke all on conversation_heads from public, anon, authenticated;

-- backfill (first apply; a re-run finds nothing to number): per game, by time then id, after any number already used
with base as (
  select match_id, coalesce(max(seq), 0) as top from match_messages group by match_id
), todo as (
  select x.id, b.top + row_number() over (partition by x.match_id order by x.created_at, x.id) as n
    from match_messages x join base b on b.match_id = x.match_id where x.seq is null
)
update match_messages x set seq = todo.n from todo where todo.id = x.id;
insert into conversation_heads (match_id, last_seq)
select match_id, max(seq) from match_messages group by match_id
on conflict (match_id) do update set last_seq = greatest(conversation_heads.last_seq, excluded.last_seq);
alter table match_messages alter column seq set not null;
create unique index if not exists match_messages_match_seq_idx on match_messages (match_id, seq);
grant select (seq) on match_messages to authenticated;

create or replace function assign_message_seq() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- the game's head row stays locked until this insert commits: numbers become visible in order
  insert into conversation_heads (match_id, last_seq) values (new.match_id, 1)
  on conflict (match_id) do update set last_seq = conversation_heads.last_seq + 1
  returning last_seq into new.seq;
  return new;
end $$;
revoke all on function assign_message_seq() from public, anon, authenticated;
-- BEFORE triggers run in name order: the guards (age, deletion, rate, rules) first, then the number
drop trigger if exists match_messages_seq on match_messages;
create trigger match_messages_seq before insert on match_messages for each row execute function assign_message_seq();

create index if not exists matches_organizer_idx on matches (organizer_id);

-- ---------- per-player read cursor ----------
create table if not exists conversation_reads (
  profile_id uuid not null references profiles(id) on delete cascade,
  match_id   uuid not null references matches(id) on delete cascade,
  read_seq   bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (profile_id, match_id)
);
alter table conversation_reads enable row level security;
revoke all on conversation_reads from public, anon, authenticated;

-- backfill from the legacy notices (first apply): a member with an unread chat notice has read up to the last message
-- before that notice; a member without one has read everything so far. Re-runs add nothing.
insert into conversation_reads (profile_id, match_id, read_seq)
select mem.pid, mem.match_id,
       case when n.first_unread is null then h.last_seq
            else coalesce((select max(x.seq) from match_messages x where x.match_id = mem.match_id and x.created_at < n.first_unread), 0) end
  from (select m.id as match_id, m.organizer_id as pid from matches m where m.organizer_id is not null
        union select mp.match_id, mp.profile_id from match_players mp where mp.status = 'accepted') mem
  join conversation_heads h on h.match_id = mem.match_id
  join profiles p on p.id = mem.pid
  left join lateral (select min(created_at) as first_unread from notifications n
                      where n.profile_id = mem.pid and n.match_id = mem.match_id and n.kind = 'match_message' and n.read_at is null) n on true
on conflict (profile_id, match_id) do nothing;

-- Re-apply after an undo (review of #285, finding 6). While 0121 was undone, every client read chat through the legacy
-- notices only, so the kept cursors may be behind what players read in that time. 0121_down leaves a marker; when it is
-- there, each kept cursor is moved FORWARD to what the legacy notices now say (the same rule as the first seeding:
-- an unread chat notice = read up to the last message before it; none = read everything). Never backwards: a cursor
-- already further is kept. Without the marker (a plain re-run) nothing changes. The marker is then removed.
do $reconcile$
begin
  if to_regclass('public.conversation_undo_marks') is not null then
    update conversation_reads cr
       set read_seq = t.seq, updated_at = now()
      from (select r.profile_id, r.match_id,
                   case when n.first_unread is null then h.last_seq
                        else coalesce((select max(x.seq) from match_messages x where x.match_id = r.match_id and x.created_at < n.first_unread), 0) end as seq
              from conversation_reads r
              join conversation_heads h on h.match_id = r.match_id
              left join lateral (select min(created_at) as first_unread from notifications n
                                  where n.profile_id = r.profile_id and n.match_id = r.match_id and n.kind = 'match_message' and n.read_at is null) n on true) t
     where cr.profile_id = t.profile_id and cr.match_id = t.match_id and t.seq > cr.read_seq;
    drop table conversation_undo_marks;
  end if;
end $reconcile$;

-- Who may read a game's conversation, and since when its messages count for them: the organiser from the start; an
-- accepted player from when they were accepted (earlier messages are history, not unread). Hidden games are left out
-- (the player hid them), as the chat list already does. Same rule as is_match_member plus match_hidden.
create or replace function conversation_since(p_match uuid, p_profile uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from match_hidden h where h.match_id = p_match and h.profile_id = p_profile) then null
    when exists (select 1 from matches m where m.id = p_match and m.organizer_id = p_profile) then '-infinity'::timestamptz
    else (select coalesce(mp.decided_at, mp.joined_at) from match_players mp where mp.match_id = p_match and mp.profile_id = p_profile and mp.status = 'accepted')
  end;
$$;
revoke all on function conversation_since(uuid, uuid) from public, anon, authenticated;

-- Is there a message the player has not read: from someone else, not deleted, not from someone they blocked, written
-- since their CURRENT acceptance, and after their cursor. The acceptance boundary applies even with a cursor (review of
-- #285, finding 4): someone who left and rejoined keeps their old cursor, and the messages written while they were away
-- are history, exactly as for someone who joins late.
create or replace function conversation_unread(p_match uuid, p_profile uuid, p_since timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from match_messages x
     left join conversation_reads r on r.profile_id = p_profile and r.match_id = p_match
     where x.match_id = p_match and x.profile_id <> p_profile and x.deleted_at is null
       and x.created_at >= p_since and (r.read_seq is null or x.seq > r.read_seq)
       and not exists (select 1 from player_blocks b where b.blocker_id = p_profile and b.blocked_id = x.profile_id));
$$;
revoke all on function conversation_unread(uuid, uuid, timestamptz) from public, anon, authenticated;

-- The authoritative count for Messages: unread conversations the caller may access. A cancelled game's chat is closed
-- (no new message can be written, and the game page shows no chat), so it leaves the inbox and the count.
create or replace function unread_conversation_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from (
    select m.id, case when m.organizer_id = auth.uid() then '-infinity'::timestamptz else coalesce(mp.decided_at, mp.joined_at) end as since
      from matches m
      left join match_players mp on mp.match_id = m.id and mp.profile_id = auth.uid() and mp.status = 'accepted'
     where auth.uid() is not null and (m.organizer_id = auth.uid() or mp.profile_id is not null) and m.status <> 'cancelled'
       and not exists (select 1 from match_hidden h where h.match_id = m.id and h.profile_id = auth.uid())
  ) a where conversation_unread(a.id, auth.uid(), a.since);
$$;
revoke all on function unread_conversation_count() from public, anon;
grant execute on function unread_conversation_count() to authenticated;

-- The inbox: every conversation the caller may access, newest activity first, keyset-paginated (no history cutoff).
-- Activity = the last visible message, else the game's creation. Pass the last row's (activity_at, match_id) to get
-- the next page. No message text, no sender, no member list.
drop function if exists my_conversations(int, timestamptz, uuid);   -- its columns grew while still a draft (sport_name)
create or replace function my_conversations(p_limit int default 30, p_before_at timestamptz default null, p_before_match uuid default null)
returns table (match_id uuid, sport text, sport_name text, club_name text, club_slug text, timezone text, start_at timestamptz, end_at timestamptz,
               status text, i_organize boolean, last_message_at timestamptz, activity_at timestamptz, unread boolean)
language sql stable security definer set search_path = public as $$
  with acc as (
    select m.*, (m.organizer_id = auth.uid()) as org,
           case when m.organizer_id = auth.uid() then '-infinity'::timestamptz else coalesce(mp.decided_at, mp.joined_at) end as since
      from matches m
      left join match_players mp on mp.match_id = m.id and mp.profile_id = auth.uid() and mp.status = 'accepted'
     where auth.uid() is not null and (m.organizer_id = auth.uid() or mp.profile_id is not null) and m.status <> 'cancelled'
       and not exists (select 1 from match_hidden h where h.match_id = m.id and h.profile_id = auth.uid())
  ), act as (
    select a.*, (select max(x.created_at) from match_messages x
                  where x.match_id = a.id and x.deleted_at is null
                    and not exists (select 1 from player_blocks b where b.blocker_id = auth.uid() and b.blocked_id = x.profile_id)) as last_at
      from acc a
  )
  select act.id, act.sport::text, sp.name_en, c.name, c.slug, coalesce(c.timezone, 'Asia/Beirut'), act.start_at, act.end_at, act.status::text, act.org,
         act.last_at, coalesce(act.last_at, act.created_at), conversation_unread(act.id, auth.uid(), act.since)
    from act left join clubs c on c.id = act.club_id left join sports sp on sp.code = act.sport::text
   where p_before_at is null or (coalesce(act.last_at, act.created_at), act.id) < (p_before_at, coalesce(p_before_match, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
   order by coalesce(act.last_at, act.created_at) desc, act.id desc
   limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;
revoke all on function my_conversations(int, timestamptz, uuid) from public, anon;
grant execute on function my_conversations(int, timestamptz, uuid) to authenticated;

-- ONE access rule for every conversation call (review of #288, finding 1): the game exists and is not cancelled; the
-- caller organises it or is an accepted player; the caller has not hidden it. my_conversations and
-- unread_conversation_count apply the same rule in their own queries (tests check they agree in every state).
create or replace function conversation_access(p_match uuid, p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_profile is not null and exists (
    select 1 from matches m
     where m.id = p_match and m.status <> 'cancelled'
       and (m.organizer_id = p_profile
            or exists (select 1 from match_players mp where mp.match_id = m.id and mp.profile_id = p_profile and mp.status = 'accepted'))
       and not exists (select 1 from match_hidden h where h.match_id = m.id and h.profile_id = p_profile));
$$;
revoke all on function conversation_access(uuid, uuid) from public, anon, authenticated;

-- A conversation's messages with their sequence numbers (what a client may later mark read up to). Deleted and blocked
-- messages blanked. With p_after_seq: the messages after it (oldest first). Without: the newest page, or the page just
-- before p_before_seq (history). At most 200; always returned in sequence order. Without access (never a member, left,
-- removed, hidden, cancelled): the explicit error 'no_access', never an empty list that looks like "no messages".
-- The rows are read in one statement that re-applies the rule in its own snapshot, so a removal committed between the
-- check and the read cannot leak a message written after it.
create or replace function conversation_messages(p_match uuid, p_after_seq bigint default null, p_before_seq bigint default null, p_limit int default 100)
returns table (id uuid, seq bigint, profile_id uuid, name text, body text, created_at timestamptz, deleted boolean, blocked boolean)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not conversation_access(p_match, me) then raise exception 'no_access'; end if;
  return query
  select * from (
    select x.id, x.seq, x.profile_id, p.name,
           case when x.deleted_at is not null or bl.blocked_id is not null then '' else x.body end,
           x.created_at, x.deleted_at is not null, bl.blocked_id is not null
      from match_messages x join profiles p on p.id = x.profile_id
      left join player_blocks bl on bl.blocker_id = me and bl.blocked_id = x.profile_id
     where x.match_id = p_match and conversation_access(p_match, me)
       and (p_after_seq is null or x.seq > p_after_seq) and (p_before_seq is null or x.seq < p_before_seq)
     -- newer than p_after_seq: the oldest of those first; otherwise the NEWEST page (before p_before_seq if given)
     order by case when p_after_seq is not null then x.seq else -x.seq end
     limit greatest(1, least(coalesce(p_limit, 100), 200))
  ) page order by page.seq;
end $$;
revoke all on function conversation_messages(uuid, bigint, bigint, int) from public, anon;
grant execute on function conversation_messages(uuid, bigint, bigint, int) to authenticated;

-- The atomic read-through. p_upto_seq = the highest sequence number the client actually received. The cursor only moves
-- forward (two devices, retries, repeats: the furthest wins), never past the game's last message. Taking the head row
-- FOR SHARE waits for a message insert in flight, so the "anything left unread?" answer and the legacy notice below
-- cannot miss a message being written at that moment.
-- Access (review of #288, finding 1): the same rule as conversation_messages, checked AFTER locking the game row and the
-- caller's membership row (FOR SHARE NOWAIT, in the order leave_match and decide_join use: game, then membership). So a
-- removal, a leave or a cancellation is either committed before (then 'no_access') or waits until this read-through
-- commits; it can never interleave. A lock held by such a change right now answers 'busy' at once (never waits, never
-- deadlocks); the client retries. Errors: 'not_authenticated', 'no_access', 'busy'.
create or replace function mark_conversation_read(p_match uuid, p_upto_seq bigint)
returns table (read_seq bigint, unread boolean)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); since timestamptz; head bigint; upto bigint; rs bigint; left_unread boolean;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  begin
    perform 1 from matches m where m.id = p_match for share nowait;
    perform 1 from match_players mp where mp.match_id = p_match and mp.profile_id = me for share nowait;
  exception when lock_not_available then raise exception 'busy';
  end;
  if not conversation_access(p_match, me) then raise exception 'no_access'; end if;
  since := coalesce(conversation_since(p_match, me), '-infinity'::timestamptz);
  select h.last_seq into head from conversation_heads h where h.match_id = p_match for share;
  upto := least(greatest(coalesce(p_upto_seq, 0), 0), coalesce(head, 0));
  insert into conversation_reads as cr (profile_id, match_id, read_seq) values (me, p_match, upto)
  on conflict (profile_id, match_id) do update set read_seq = greatest(cr.read_seq, excluded.read_seq), updated_at = now()
  returning cr.read_seq into rs;
  left_unread := conversation_unread(p_match, me, since);
  -- the legacy chat notice (old clients' Activity): read only when nothing is left unread
  if not left_unread then
    update notifications set read_at = now() where profile_id = me and match_id = p_match and kind = 'match_message' and read_at is null;
  end if;
  read_seq := rs; unread := left_unread;
  return next;
end $$;
revoke all on function mark_conversation_read(uuid, bigint) from public, anon;
grant execute on function mark_conversation_read(uuid, bigint) to authenticated;

-- ---------- C. version-aware marking of general notices ----------
alter table notifications add column if not exists rev int not null default 1;
grant select (rev) on notifications to authenticated;

-- 0119's writer, now bumping the version when it refreshes a notice in place
create or replace function put_booking_notice(p_profile uuid, p_kind text, p_booking uuid, p_actor uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  select id into nid from notifications
   where profile_id = p_profile and booking_id = p_booking and kind = p_kind and read_at is null
   limit 1 for update nowait;
  if nid is not null then
    update notifications set body = p_body, created_at = now(), rev = rev + 1 where id = nid;
  else
    insert into notifications (profile_id, kind, match_id, booking_id, actor_id, body)
    values (p_profile, p_kind, null, p_booking, p_actor, p_body);
  end if;
end $$;
revoke all on function put_booking_notice(uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- Mark the notices a client DISPLAYED, each with the version it displayed: [{"id": "...", "rev": 2}, ...] (at most
-- 200). A notice refreshed since stays unread and is listed in "stale"; ids that are not the caller's, or unknown, are
-- listed in "unknown"; already read ones change nothing. Repeating the call is harmless.
create or replace function mark_notices_read_v(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); it jsonb; nid uuid; nrev int; marked int := 0; stale jsonb := '[]'; unknown jsonb := '[]'; cur record;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then raise exception 'bad_items'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    begin
      nid := (it->>'id')::uuid; nrev := (it->>'rev')::int;
    exception when others then raise exception 'bad_items';
    end;
    if nid is null or nrev is null then raise exception 'bad_items'; end if;
    update notifications set read_at = now() where id = nid and profile_id = me and rev = nrev and read_at is null;
    if found then marked := marked + 1;
    else
      select rev, read_at into cur from notifications where id = nid and profile_id = me;
      if not found then unknown := unknown || to_jsonb(nid);
      elsif cur.read_at is null then stale := stale || to_jsonb(nid);
      end if;
    end if;
  end loop;
  return jsonb_build_object('marked', marked, 'stale', stale, 'unknown', unknown);
end $$;
revoke all on function mark_notices_read_v(jsonb) from public, anon;
grant execute on function mark_notices_read_v(jsonb) to authenticated;

-- The two indicators (0119's function, same name and shape): Bell = unread notices except chat; Messages = unread
-- CONVERSATIONS (no longer chat notices). Delivers the caller's queued notices first, as before.
create or replace function unread_notice_counts(out notices int, out messages int) returns record
language plpgsql volatile security definer set search_path = public as $$
begin
  perform deliver_my_notices();
  select count(*)::int into notices from notifications where profile_id = auth.uid() and read_at is null and kind <> 'match_message';
  messages := unread_conversation_count();
  notices := coalesce(notices, 0); messages := coalesce(messages, 0);
end $$;
revoke all on function unread_notice_counts() from public, anon;
grant execute on function unread_notice_counts() to authenticated;

-- ---------- D. audited admin recovery ----------
create table if not exists notice_admin_actions (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  admin_id  uuid not null,                 -- no foreign key: the record outlives the admin's account
  action    text not null check (action in ('retry_now', 'resolve')),
  outbox_id bigint,                        -- null: "retry every escalated notice"
  affected  int not null,
  reason    text
);
alter table notice_admin_actions enable row level security;
revoke all on notice_admin_actions from public, anon, authenticated;

create or replace function retry_notice_now(p_id bigint default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  update notice_outbox set next_attempt_at = now()
   where status = 'pending' and escalated_at is not null and (p_id is null or id = p_id) and next_attempt_at > now();
  get diagnostics n = row_count;
  insert into notice_admin_actions (admin_id, action, outbox_id, affected) values (auth.uid(), 'retry_now', p_id, n);
  return n;
end $$;
revoke all on function retry_notice_now(bigint) from public, anon;
grant execute on function retry_notice_now(bigint) to authenticated;

create or replace function resolve_notice(p_id bigint, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare st text; esc timestamptz;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_reason is null or p_reason not in ('club_told_player', 'not_needed', 'other') then raise exception 'bad_reason'; end if;
  select status, escalated_at into st, esc from notice_outbox where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if st <> 'pending' then return false; end if;
  if esc is null then raise exception 'not_escalated'; end if;
  update notice_outbox set status = 'resolved', resolution = p_reason, resolved_by = auth.uid(), done_at = now(), actor_id = null, body = null where id = p_id;
  insert into notice_admin_actions (admin_id, action, outbox_id, affected, reason) values (auth.uid(), 'resolve', p_id, 1, p_reason);
  return true;
end $$;
revoke all on function resolve_notice(bigint, text) from public, anon;
grant execute on function resolve_notice(bigint, text) to authenticated;

-- ---------- E. relevance of queued game notices ----------
create or replace function notice_outbox_try(r notice_outbox) returns text
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; act uuid := r.actor_id; org uuid;
begin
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

-- ---------- F. a closing account leaves the queue at once ----------
-- Never waits and never stops the closing: rows a retry worker holds at that instant are left to the worker, whose own
-- rule drops them at delivery; any failure here is recorded, the closing goes on.
create or replace function notice_outbox_on_closing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' then return null; end if;
  begin
    update notice_outbox o set status = 'dropped', done_at = now(), actor_id = null, body = null
     where o.id in (select id from notice_outbox where status = 'pending'
                     and (profile_id = new.subject_id or (source = 'notice' and actor_id = new.subject_id))
                     for update skip locked);
    update notice_outbox o set actor_id = null
     where o.id in (select id from notice_outbox where status = 'pending' and source = 'booking' and actor_id = new.subject_id for update skip locked);
  exception when others then
    perform record_notice_failure('notice_outbox_on_closing', null, sqlstate);
  end;
  return null;
end $$;
revoke all on function notice_outbox_on_closing() from public, anon, authenticated;
drop trigger if exists account_deletions_notice_outbox on account_deletions;
create trigger account_deletions_notice_outbox after insert or update of status on account_deletions
  for each row execute function notice_outbox_on_closing();

-- ---------- G. server-only tables are not "writes by a closing account" ----------
-- 0086 attaches closed_account_lockout (refuse writes while the CALLER's account is closing) to every table that exists
-- when it runs. On staging it ran before these tables existed; a database rebuilt by re-running every migration (local
-- and CI) would attach it to them, and then a closing account's own action (leaving its games) could neither write nor
-- queue nor even record a notice failure. These tables are written only by server functions on others' behalf: keep
-- them free of it everywhere, so every database behaves as staging does.
do $$
declare t text;
begin
  foreach t in array array['notice_outbox', 'notice_failures', 'conversation_reads', 'conversation_heads', 'notice_admin_actions'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists closed_account_lockout on %I', t);
    end if;
  end loop;
end $$;
