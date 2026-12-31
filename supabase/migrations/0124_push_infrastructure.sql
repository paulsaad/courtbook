-- 0124 Push notifications, icon badges and read provenance (PR #292 §2.1, §3; contract docs/notifications/CONTRACT-080.md
-- §3-§5). Nothing here sends anything: the sender (src/app/api/internal/push/send) is off until PUSH_ENABLED and its
-- credentials are configured, which is a separate authorization.
--
-- Shape of the design (plan §3.5, §3.6, §3.9, §3.10):
--   * push_devices: one row per app installation, bound to ONE account at a time, with the hash of a device secret only
--     the phone holds. register_push_device binds or heartbeats; forget_push_device (no session needed) deletes only on
--     the exact secret. A binding of another account can only be taken over with proof (see register_push_device).
--   * push_events: APPEND-ONLY dirty marks written by exception-guarded statement triggers inside users' transactions
--     (notices, messages, read cursors, memberships). No primary key, no unique index, no foreign key: an insert never
--     waits for another insert or for a row lock. Every function that runs inside a user's transaction has
--     lock_timeout 100ms (per lock acquisition) and catches every error: a push problem never fails the user's action.
--     Events are an optimisation: the sender re-derives all work from the source tables (24 h horizon).
--   * push_outbox: one row per LOGICAL job, unique per (device, notice, rev), (device, conversation, seq) and
--     (device, badge generation). Claimed FOR UPDATE SKIP LOCKED with every authorisation re-checked at claim time.
--     Hand-over to Expo is at least once while unacknowledged; delivery is best effort (§3.11). Never "exactly once".
--   * Badge: computed at send time, never queued. Per account generation g (monotonic). A sync is sent when the count
--     differs OR the device has read items still shown (clear set), independently of the count (§3.5).
--   * Sender privilege: the role push_sender can execute the sender's functions and nothing else in this schema (tested
--     against every function and table). See docs/notifications/PUSH-SENDER.md for the credential boundary.
--   * Read provenance: notice_read_audit, closed (no policy, no grants), 30-day retention enforced by push_maintenance
--     and checked by push_health. The direct update(read_at) grant on notifications is revoked.
-- Undo: supabase/rollback/0124_down.sql.

-- ------------------------------------------------------------------------------------------------------- roles
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'push_sender') then create role push_sender nologin noinherit; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticator') then execute 'grant push_sender to authenticator'; end if;
end $$;
grant usage on schema public to push_sender;
-- The sender's limits (§3.10 B4). A function-level SET statement_timeout does NOT bound the function: the timer is armed
-- when the top-level statement starts, with the value then in force (tested in supabase/tests/push/push.sh T1). PostgREST
-- applies the impersonated role's own settings at the start of each request, so the bound is set on the role.
-- Function-level lock_timeout does work (it is read at each lock wait) and stays on the functions.
alter role push_sender set statement_timeout = '10s';
alter role push_sender set lock_timeout = '1s';
alter role push_sender set idle_in_transaction_session_timeout = '15s';

-- ------------------------------------------------------------------------------------------------------- tables
create table if not exists push_devices (
  installation    uuid primary key,
  profile_id      uuid not null references profiles(id) on delete cascade,
  secret_hash     bytea not null,
  binding_id      uuid not null,
  session_id      uuid,                                   -- the auth session that bound it (JWT claim session_id)
  owner_since     timestamptz not null default now(),     -- first bind for THIS account (not reset by same-account binds)
  bound_at        timestamptz not null default now(),
  last_seen       timestamptz not null default now(),     -- heartbeat; sends only within 30 days (lease, O5)
  token           text not null check (token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,180}\]$'),
  platform        text not null check (platform in ('ios', 'android')),
  build           text check (char_length(build) <= 40),
  badge_sent      int,
  g_sent          bigint,
  disabled_at     timestamptz,
  disabled_reason text
);
create index if not exists push_devices_profile_idx on push_devices (profile_id);
create index if not exists push_devices_token_idx on push_devices (token);
alter table push_devices enable row level security;   -- no policy: the RPCs below only
revoke all on push_devices from public, anon, authenticated;

create table if not exists push_settings (
  profile_id uuid primary key references profiles(id) on delete cascade,
  messages   boolean not null default true,
  games      boolean not null default true,
  bookings   boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table push_settings enable row level security;
revoke all on push_settings from public, anon, authenticated;

-- per account: the badge generation (written by the sender and the heartbeat only, never inside a booking or chat send)
create table if not exists push_accounts (
  profile_id  uuid primary key references profiles(id) on delete cascade,
  g           bigint not null default 0,
  dirty       boolean not null default true,
  checked_at  timestamptz
);
alter table push_accounts enable row level security;
revoke all on push_accounts from public, anon, authenticated;

-- append-only dirty marks (see the header). profile_id null with a match_id: every member of that game.
create table if not exists push_events (
  id         bigint generated always as identity,
  at         timestamptz not null default now(),
  profile_id uuid,
  match_id   uuid,
  what       text not null
);
create index if not exists push_events_id_idx on push_events using brin (id);
alter table push_events enable row level security;
revoke all on push_events from public, anon, authenticated;

create table if not exists push_outbox (
  id              bigint generated always as identity primary key,
  installation    uuid not null references push_devices(installation) on delete cascade,
  profile_id      uuid not null,
  kind            text not null check (kind in ('n', 'c', 'r')),
  notice_id       uuid,
  rev             int,
  match_id        uuid,
  seq             bigint,
  g               bigint,
  badge           int,
  clear           jsonb,
  status          text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'failed')),
  skip_reason     text,
  not_before      timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  claimed_until   timestamptz,
  attempts        int not null default 0,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  ticket_id       text,
  receipt_checked_at timestamptz,
  error_code      text,
  cleared_at      timestamptz,
  clear_job       bigint,                    -- the badge sync (kind 'r') carrying this alert's clear, while pending
  check ((kind = 'n' and notice_id is not null and rev is not null)
      or (kind = 'c' and match_id is not null and seq is not null)
      or (kind = 'r' and g is not null))
);
create unique index if not exists push_outbox_notice_key on push_outbox (installation, notice_id, rev) where kind = 'n';
create unique index if not exists push_outbox_chat_key on push_outbox (installation, match_id, seq) where kind = 'c';
create unique index if not exists push_outbox_sync_key on push_outbox (installation, g) where kind = 'r';
create index if not exists push_outbox_due_idx on push_outbox (next_attempt_at) where status = 'pending';
create index if not exists push_outbox_clear_idx on push_outbox (installation) where cleared_at is null and kind in ('n', 'c') and status = 'sent';
create index if not exists push_outbox_receipt_idx on push_outbox (sent_at) where ticket_id is not null and receipt_checked_at is null;
alter table push_outbox enable row level security;
revoke all on push_outbox from public, anon, authenticated;

-- read provenance (§2.1): closed, minimal, 30 days
create table if not exists notice_read_audit (
  id         bigint generated always as identity,
  notice_id  uuid not null,
  profile_id uuid not null,
  read_at    timestamptz not null default now(),
  session_id uuid,
  via        text not null check (via in ('app-game', 'app-booking', 'app-activity', 'web-game', 'web-bell', 'unspecified'))
);
create index if not exists notice_read_audit_at_idx on notice_read_audit (read_at);
create index if not exists notice_read_audit_notice_idx on notice_read_audit (notice_id);
alter table notice_read_audit enable row level security;
revoke all on notice_read_audit from public, anon, authenticated;

-- 0103 left a direct update(read_at) grant on notifications: marking must go through the version-safe function
revoke update (read_at) on notifications from authenticated;

-- ------------------------------------------------------------------------------------------------------- helpers
create or replace function push_session_id() returns uuid
language plpgsql stable set search_path = public as $$
begin
  return nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')::uuid;
exception when others then return null;
end $$;
revoke all on function push_session_id() from public, anon, authenticated;

create or replace function push_category(p_kind text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_cancelled_platform') then 'bookings'
    when p_kind in ('join_request', 'join_accepted', 'join_declined', 'player_removed', 'player_left', 'player_joined',
                    'match_cancelled', 'match_full_waiting', 'booking_moved', 'booking_unlinked', 'court_resolved', 'court_lost') then 'games'
  end;
$$;
revoke all on function push_category(text) from public, anon, authenticated;

-- the four D10 texts; nothing else ever reaches a lock screen
create or replace function push_text(p_kind text, p_grouped boolean default false) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind = 'chat' and p_grouped then 'You have new messages.'
    when p_kind = 'chat' then 'You have a new message.'
    when push_category(p_kind) = 'games' then 'You have a game update.'
    when push_category(p_kind) = 'bookings' then 'You have a booking update.'
  end;
$$;
revoke all on function push_text(text, boolean) from public, anon, authenticated;

create or replace function push_account_closing(p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_deletions d where d.subject_id = p_profile and d.status not in ('done', 'cancelled'));
$$;
revoke all on function push_account_closing(uuid) from public, anon, authenticated;

-- Bell + Messages for one account (0121's two counts, for any profile; the sender's badge)
create or replace function push_unread_count(p_profile uuid) returns int
language sql stable security definer set search_path = public as $$
  select (select count(*)::int from notifications where profile_id = p_profile and read_at is null and kind <> 'match_message')
       + (select count(*)::int from (
            select m.id, case when m.organizer_id = p_profile then '-infinity'::timestamptz else coalesce(mp.decided_at, mp.joined_at) end as since
              from matches m
              left join match_players mp on mp.match_id = m.id and mp.profile_id = p_profile and mp.status = 'accepted'
             where (m.organizer_id = p_profile or mp.profile_id is not null) and m.status <> 'cancelled'
               and not exists (select 1 from match_hidden h where h.match_id = m.id and h.profile_id = p_profile)
          ) a where conversation_unread(a.id, p_profile, a.since));
$$;
revoke all on function push_unread_count(uuid) from public, anon, authenticated;

-- the newest unread message seq of a conversation for a profile (null: nothing unread), and how many are unread
create or replace function push_chat_unread(p_match uuid, p_profile uuid, out top_seq bigint, out n int, out newest_at timestamptz)
language sql stable security definer set search_path = public as $$
  select max(x.seq), count(*)::int, max(x.created_at)
    from match_messages x
    left join conversation_reads r on r.profile_id = p_profile and r.match_id = p_match
   where x.match_id = p_match and x.profile_id <> p_profile and x.deleted_at is null
     and x.created_at >= coalesce(conversation_since(p_match, p_profile), 'infinity'::timestamptz)
     and (r.read_seq is null or x.seq > r.read_seq)
     and not exists (select 1 from player_blocks b where b.blocker_id = p_profile and b.blocked_id = x.profile_id);
$$;
revoke all on function push_chat_unread(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------------- dirty marks
-- Statement-level, one multi-row insert, lock_timeout 100ms per acquisition, every error caught (§3.10 B1). A dropped
-- event only delays a badge sync to the next sweep (B2).
create or replace function push_mark_notices() returns trigger
language plpgsql security definer set search_path = public set lock_timeout = '100ms' as $$
begin
  begin
    if tg_op = 'DELETE' then
      insert into push_events (profile_id, what) select distinct o.profile_id, 'notice' from old_rows o;
    else
      insert into push_events (profile_id, what) select distinct n.profile_id, 'notice' from new_rows n;
    end if;
  exception when others then null;   -- never the user's problem; the sweep re-derives
  end;
  return null;
end $$;
revoke all on function push_mark_notices() from public, anon, authenticated;
drop trigger if exists push_mark_notices_ins on notifications;
drop trigger if exists push_mark_notices_upd on notifications;
drop trigger if exists push_mark_notices_del on notifications;
create trigger push_mark_notices_ins after insert on notifications referencing new table as new_rows for each statement execute function push_mark_notices();
create trigger push_mark_notices_upd after update on notifications referencing new table as new_rows for each statement execute function push_mark_notices();
create trigger push_mark_notices_del after delete on notifications referencing old table as old_rows for each statement execute function push_mark_notices();

create or replace function push_mark_match() returns trigger
language plpgsql security definer set search_path = public set lock_timeout = '100ms' as $$
begin
  begin
    if tg_table_name = 'match_messages' then
      insert into push_events (match_id, what) select distinct n.match_id, 'message' from new_rows n;
    elsif tg_table_name = 'conversation_reads' then
      insert into push_events (profile_id, match_id, what) select n.profile_id, n.match_id, 'cursor' from new_rows n;
    elsif tg_table_name = 'match_players' then
      if tg_op = 'DELETE' then
        insert into push_events (profile_id, match_id, what) select o.profile_id, o.match_id, 'member' from old_rows o;
      else
        insert into push_events (profile_id, match_id, what) select n.profile_id, n.match_id, 'member' from new_rows n;
      end if;
    elsif tg_table_name = 'match_hidden' then
      insert into push_events (profile_id, match_id, what) select n.profile_id, n.match_id, 'hidden' from new_rows n;
    elsif tg_table_name = 'matches' then
      insert into push_events (match_id, what) select distinct n.id, 'game' from new_rows n;
    end if;
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function push_mark_match() from public, anon, authenticated;
drop trigger if exists push_mark_messages on match_messages;
drop trigger if exists push_mark_messages_upd on match_messages;
drop trigger if exists push_mark_cursor_ins on conversation_reads;
drop trigger if exists push_mark_cursor_upd on conversation_reads;
drop trigger if exists push_mark_members_ins on match_players;
drop trigger if exists push_mark_members_upd on match_players;
drop trigger if exists push_mark_members_del on match_players;
drop trigger if exists push_mark_hidden on match_hidden;
drop trigger if exists push_mark_games on matches;
create trigger push_mark_messages after insert on match_messages referencing new table as new_rows for each statement execute function push_mark_match();
create trigger push_mark_messages_upd after update on match_messages referencing new table as new_rows for each statement execute function push_mark_match();
create trigger push_mark_cursor_ins after insert on conversation_reads referencing new table as new_rows for each statement execute function push_mark_match();
create trigger push_mark_cursor_upd after update on conversation_reads referencing new table as new_rows for each statement execute function push_mark_match();
create trigger push_mark_members_ins after insert on match_players referencing new table as new_rows for each statement execute function push_mark_match();
create trigger push_mark_members_upd after update on match_players referencing new table as new_rows for each statement execute function push_mark_match();
create trigger push_mark_members_del after delete on match_players referencing old table as old_rows for each statement execute function push_mark_match();
create trigger push_mark_hidden after insert on match_hidden referencing new table as new_rows for each statement execute function push_mark_match();
create trigger push_mark_games after update on matches referencing new table as new_rows for each statement execute function push_mark_match();

-- Account closing starts: its devices and pending pushes go at once (§3.2), inside the closing request's own transaction
-- (never a booking's). Guarded like the marks.
create or replace function push_forget_closing() returns trigger
language plpgsql security definer set search_path = public set lock_timeout = '100ms' as $$
begin
  if new.status in ('done', 'cancelled') then return null; end if;
  begin
    delete from push_devices where profile_id = new.subject_id;   -- cascades to its outbox rows
    delete from notice_read_audit where profile_id = new.subject_id;
  exception when others then null;   -- the sender's claim check (closing) still stops every send
  end;
  return null;
end $$;
revoke all on function push_forget_closing() from public, anon, authenticated;
drop trigger if exists push_forget_closing on account_deletions;
create trigger push_forget_closing after insert or update of status on account_deletions for each row execute function push_forget_closing();

-- ------------------------------------------------------------------------------------------------------- app RPCs
-- register_push_device: BIND or HEARTBEAT (contract §3). Returns {device_secret, badge, g}.
--   * HEARTBEAT: the installation is bound to the caller under the caller's auth session and p_rotate is false. No new
--     secret. The token is replaced if it changed (token rotation). badge and g re-base the icon.
--   * BIND: the installation is new, or bound to the caller under another session, or p_rotate (the phone lost the
--     answer to a bind or could not store the secret). A new 64-hex secret and binding_id; the stored hash replaced.
--   * TAKE-OVER from ANOTHER account (O4) is allowed only when the phone proves it holds the current binding
--     (p_current_secret matches), or that binding's lease has ended (no heartbeat for 30 days), or its auth session no
--     longer exists (signed out online). Otherwise 'installation_bound': a delayed or replayed request of an older
--     account can never take a newer account's binding (Paul, 7 Dec, 4.2 case 7). The phone recovers by sending its
--     pending forget, or by passing the secret it holds.
--   * The same Expo token on another installation: the caller's OWN other installations are removed (a reinstall);
--     another ACCOUNT's is only paused ('token_moved') and resumes on its own next registration. Folded in from 0131
--     (#352, review §3, 7 Dec) at integration: 0124 is on no remote database, so it carries the corrected rule itself
--     and the release sequence keeps 0123-0126 for 0.8.0 (allocation A).
create or replace function register_push_device(p_installation uuid, p_token text, p_platform text, p_build text,
                                                p_rotate boolean default false, p_current_secret text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); sess uuid := push_session_id(); d push_devices%rowtype; secret text; bind boolean;
  newg bigint; cnt int; same_account boolean;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_installation is null or p_platform is null or p_platform not in ('ios', 'android')
     or p_token is null or char_length(p_token) > 200 or p_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,180}\]$'
     or (p_build is not null and char_length(p_build) > 40) then
    raise exception 'bad_input';
  end if;
  if push_account_closing(me) then raise exception 'forbidden'; end if;

  select * into d from push_devices where installation = p_installation for update;
  same_account := found and d.profile_id = me;
  if found and not same_account then
    if not (
         (p_current_secret is not null and sha256(convert_to(p_current_secret, 'UTF8')) = d.secret_hash)
      or d.last_seen < now() - interval '30 days'
      or (d.session_id is not null and to_regclass('auth.sessions') is not null and not push_session_exists(d.session_id))
    ) then
      raise exception 'installation_bound';
    end if;
  end if;
  bind := not found or not same_account or coalesce(p_rotate, false) or d.session_id is distinct from sess;

  -- 0131: the same Expo token on another installation. Possession of a token is not proof of anything (it is not a
  -- secret the server issued), so it may never remove or take another ACCOUNT's registration:
  --   * the caller's own other installations with this token (a reinstall by the same person): removed, as before;
  --   * another account's installation with this token: NOT removed. Its delivery stops at once ('token_moved') and its
  --     queued pushes are dropped, so that account's notices never reach the phone that now holds the token (a phone
  --     reinstalled and signed in to another account). If that installation is still alive, its own next registration
  --     (its session, or its secret) re-enables it and stops this one in turn: a stolen token can at most pause the
  --     owner's pushes until its next heartbeat, never remove its binding or its account's right to it.
  delete from push_devices where token = p_token and installation <> p_installation and profile_id = me;
  with moved as (
    update push_devices set disabled_at = now(), disabled_reason = 'token_moved'
     where token = p_token and installation <> p_installation and profile_id <> me and disabled_at is null
    returning installation)
  delete from push_outbox o using moved where o.installation = moved.installation and o.status = 'pending';
  if bind then
    secret := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');   -- 64 hex, ~244 random bits
    insert into push_devices as x (installation, profile_id, secret_hash, binding_id, session_id, owner_since, bound_at, last_seen,
                                   token, platform, build, badge_sent, g_sent, disabled_at, disabled_reason)
    values (p_installation, me, sha256(convert_to(secret, 'UTF8')), gen_random_uuid(), sess, now(), now(), now(),
            p_token, p_platform, p_build, null, null, null, null)
    on conflict (installation) do update set
      profile_id = excluded.profile_id, secret_hash = excluded.secret_hash, binding_id = excluded.binding_id,
      session_id = excluded.session_id,
      owner_since = case when x.profile_id = excluded.profile_id then x.owner_since else now() end,
      bound_at = now(), last_seen = now(), token = excluded.token, platform = excluded.platform, build = excluded.build,
      badge_sent = null, g_sent = null, disabled_at = null, disabled_reason = null;
    -- a take-over: nothing queued for the previous account may reach this phone
    if found and not same_account then
      delete from push_outbox where installation = p_installation and profile_id <> me and status = 'pending';
    end if;
  else
    -- 0131: a heartbeat from the proven installation (same account, same session) re-enables it after 'token_moved'
    update push_devices set last_seen = now(), token = p_token, platform = p_platform, build = p_build,
                            disabled_at = case when (disabled_reason = 'device_not_registered' and token <> p_token) or disabled_reason = 'token_moved' then null else disabled_at end,
                            disabled_reason = case when (disabled_reason = 'device_not_registered' and token <> p_token) or disabled_reason = 'token_moved' then null else disabled_reason end
     where installation = p_installation;
  end if;
  insert into push_accounts as a (profile_id, g, dirty) values (me, 1, true)
  on conflict (profile_id) do update set g = a.g + 1
  returning g into newg;
  cnt := push_unread_count(me);
  update push_devices set badge_sent = cnt, g_sent = newg where installation = p_installation;
  return jsonb_build_object('device_secret', secret, 'badge', cnt, 'g', newg);
end $$;
revoke all on function register_push_device(uuid, text, text, text, boolean, text) from public, anon;
grant execute on function register_push_device(uuid, text, text, text, boolean, text) to authenticated;

-- auth.sessions exists on Supabase, not in the local shim: looked up dynamically
create or replace function push_session_exists(p_session uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare ok boolean;
begin
  if p_session is null or to_regclass('auth.sessions') is null then return true; end if;
  execute 'select exists (select 1 from auth.sessions where id = $1)' into ok using p_session;
  return ok;
end $$;
revoke all on function push_session_exists(uuid) from public, anon, authenticated;

-- forget_push_device: no session needed (offline sign-out, O2). Deletes only on the installation AND the exact secret.
-- 'stale' for anything else, a malformed secret included: the phone discards it, never retries.
create or replace function forget_push_device(p_installation uuid, p_device_secret text) returns text
language plpgsql security definer set search_path = public set lock_timeout = '1s' as $$
begin
  if p_installation is null or p_device_secret is null or p_device_secret !~ '^[0-9a-f]{64}$' then return 'stale'; end if;
  delete from push_devices where installation = p_installation and secret_hash = sha256(convert_to(p_device_secret, 'UTF8'));
  return case when found then 'forgotten' else 'stale' end;
end $$;
revoke all on function forget_push_device(uuid, text) from public;
grant execute on function forget_push_device(uuid, text) to anon, authenticated;

create or replace function push_preferences(out messages boolean, out games boolean, out bookings boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select coalesce(s.messages, true), coalesce(s.games, true), coalesce(s.bookings, true) into messages, games, bookings
    from (select 1) one left join push_settings s on s.profile_id = auth.uid();
end $$;
revoke all on function push_preferences() from public, anon;
grant execute on function push_preferences() to authenticated;

create or replace function set_push_preferences(p_messages boolean, p_games boolean, p_bookings boolean,
                                                out messages boolean, out games boolean, out bookings boolean)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_messages is null or p_games is null or p_bookings is null then raise exception 'bad_input'; end if;
  insert into push_settings as s (profile_id, messages, games, bookings) values (auth.uid(), p_messages, p_games, p_bookings)
  on conflict (profile_id) do update set messages = excluded.messages, games = excluded.games, bookings = excluded.bookings, updated_at = now()
  returning s.messages, s.games, s.bookings into messages, games, bookings;
  -- a category switched off: what is still queued for it is not sent (re-checked at claim anyway)
  update push_outbox o set status = 'skipped', skip_reason = 'preference'
   where o.profile_id = auth.uid() and o.status = 'pending' and (
         (o.kind = 'c' and not p_messages)
      or (o.kind = 'n' and exists (select 1 from notifications n where n.id = o.notice_id
                                    and ((push_category(n.kind) = 'games' and not p_games) or (push_category(n.kind) = 'bookings' and not p_bookings)))));
end $$;
revoke all on function set_push_preferences(boolean, boolean, boolean) from public, anon;
grant execute on function set_push_preferences(boolean, boolean, boolean) to authenticated;

-- mark_notices_read_v with read provenance (§2.1, contract §4). Same answer shape; p_read_via optional (old callers).
-- The audit insert is exception-guarded with lock_timeout 100ms: it never fails the mark.
drop function if exists mark_notices_read_v(jsonb);
create or replace function mark_notices_read_v(p_items jsonb, p_read_via text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); it jsonb; nid uuid; nrev int; marked int := 0; stale jsonb := '[]'; unknown jsonb := '[]'; cur record;
        done uuid[] := '{}';
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then raise exception 'bad_items'; end if;
  if p_read_via is not null and p_read_via not in ('app-game', 'app-booking', 'app-activity', 'web-game', 'web-bell') then raise exception 'bad_items'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    begin
      nid := (it->>'id')::uuid; nrev := (it->>'rev')::int;
    exception when others then raise exception 'bad_items';
    end;
    if nid is null or nrev is null then raise exception 'bad_items'; end if;
    update notifications set read_at = now() where id = nid and profile_id = me and rev = nrev and read_at is null;
    if found then marked := marked + 1; done := done || nid;
    else
      select rev, read_at into cur from notifications where id = nid and profile_id = me;
      if not found then unknown := unknown || to_jsonb(nid);
      elsif cur.read_at is null then stale := stale || to_jsonb(nid);
      end if;
    end if;
  end loop;
  if array_length(done, 1) > 0 then perform push_audit_reads(done, me, coalesce(p_read_via, 'unspecified')); end if;
  return jsonb_build_object('marked', marked, 'stale', stale, 'unknown', unknown);
end $$;
revoke all on function mark_notices_read_v(jsonb, text) from public, anon;
grant execute on function mark_notices_read_v(jsonb, text) to authenticated;

create or replace function push_audit_reads(p_ids uuid[], p_profile uuid, p_via text) returns void
language plpgsql security definer set search_path = public set lock_timeout = '100ms' as $$
begin
  begin
    insert into notice_read_audit (notice_id, profile_id, session_id, via) select unnest(p_ids), p_profile, push_session_id(), p_via;
  exception when others then null;   -- the mark stands
  end;
end $$;
revoke all on function push_audit_reads(uuid[], uuid, text) from public, anon, authenticated;

-- one incident, one notice: service role only (run in an authorized read-only workflow)
create or replace function notice_read_trace(p_notice uuid)
returns table (read_at timestamptz, via text, session_id uuid)
language sql stable security definer set search_path = public as $$
  select a.read_at, a.via, a.session_id from notice_read_audit a where a.notice_id = p_notice order by a.read_at;
$$;
revoke all on function notice_read_trace(uuid) from public, anon, authenticated;
grant execute on function notice_read_trace(uuid) to service_role;

-- ------------------------------------------------------------------------------------------------------- sender
-- push_prepare: ONE run at a time (try-lock, never waits). Consumes events into dirty accounts, re-derives alert jobs
-- from the source tables (24 h horizon) and runs the badge pass for dirty accounts. Returns what it did.
create or replace function push_prepare(p_accounts int default 200)
returns table (events int, notice_jobs int, chat_jobs int, syncs int, busy boolean)
language plpgsql security definer set search_path = public
  set lock_timeout = '1s' as $$
declare top bigint; acc record; dev record; cnt int; newg bigint; items jsonb; ids bigint[]; jid bigint;
begin
  events := 0; notice_jobs := 0; chat_jobs := 0; syncs := 0; busy := false;
  if not pg_try_advisory_xact_lock(hashtext('push_prepare')) then busy := true; return next; return; end if;

  -- 1. events -> dirty accounts (a message event: every member of the game)
  select max(id) into top from push_events;
  if top is not null then
    insert into push_accounts as a (profile_id, dirty)
    select distinct p.pid, true from (
      select e.profile_id as pid from push_events e where e.id <= top and e.profile_id is not null
      union
      select m.organizer_id from push_events e join matches m on m.id = e.match_id where e.id <= top and e.profile_id is null
      union
      select mp.profile_id from push_events e join match_players mp on mp.match_id = e.match_id where e.id <= top and e.profile_id is null
    ) p
    where p.pid is not null and exists (select 1 from push_devices d where d.profile_id = p.pid)
    on conflict (profile_id) do update set dirty = true;
    delete from push_events where id <= top;
    get diagnostics events = row_count;
  end if;

  -- 2. notice alerts: unread, pushable kind, within 24 h, after this account's first bind on that device, not the
  --    player's own action (an own booking's confirmation included), one per (device, notice, rev)
  insert into push_outbox (installation, profile_id, kind, notice_id, rev)
  select d.installation, d.profile_id, 'n', n.id, n.rev
    from push_devices d
    join notifications n on n.profile_id = d.profile_id and n.read_at is null
   where d.disabled_at is null and d.last_seen > now() - interval '30 days'
     and n.created_at > now() - interval '24 hours' and n.created_at >= d.owner_since
     and push_category(n.kind) is not null
     and n.actor_id is distinct from n.profile_id
     and not (n.kind = 'booking_confirmed' and exists (select 1 from bookings b where b.id = n.booking_id and b.created_by = n.profile_id))
  on conflict do nothing;
  get diagnostics notice_jobs = row_count;

  -- 3. chat alerts: the newest unread seq per (device, conversation). A pending job is moved up to it (the trailing send
  --    carries the latest); otherwise a new job, held until 30 s after the last alert unless that alert was read since.
  for dev in
    select d.installation, d.profile_id, d.owner_since, c.match_id, u.top_seq, u.newest_at
      from push_devices d
      join lateral (select m.id as match_id from matches m where m.status <> 'cancelled'
                     and (m.organizer_id = d.profile_id or exists (select 1 from match_players mp where mp.match_id = m.id and mp.profile_id = d.profile_id and mp.status = 'accepted'))
                     and exists (select 1 from match_messages x where x.match_id = m.id and x.created_at > now() - interval '24 hours')) c on true
      cross join lateral push_chat_unread(c.match_id, d.profile_id) u
     where d.disabled_at is null and d.last_seen > now() - interval '30 days'
       and u.top_seq is not null and u.newest_at > now() - interval '24 hours' and u.newest_at >= d.owner_since
  loop
    if exists (select 1 from push_outbox o where o.installation = dev.installation and o.kind = 'c' and o.match_id = dev.match_id and o.seq >= dev.top_seq) then
      continue;
    end if;
    update push_outbox set seq = dev.top_seq
     where installation = dev.installation and kind = 'c' and match_id = dev.match_id and status = 'pending' and claimed_until is null;
    if not found then
      insert into push_outbox (installation, profile_id, kind, match_id, seq, not_before, next_attempt_at)
      select dev.installation, dev.profile_id, 'c', dev.match_id, dev.top_seq, nb, nb
        from (select coalesce((
                select case when coalesce((select r.read_seq from conversation_reads r where r.profile_id = dev.profile_id and r.match_id = dev.match_id), 0) >= o.seq
                            then now() else greatest(now(), o.sent_at + interval '30 seconds') end
                  from push_outbox o where o.installation = dev.installation and o.kind = 'c' and o.match_id = dev.match_id and o.status = 'sent'
                 order by o.sent_at desc limit 1), now()) as nb) t
      on conflict do nothing;
    end if;
    chat_jobs := chat_jobs + 1;
  end loop;

  -- 4. badge pass for dirty accounts, plus a rotating check of the others (B2): per account try-lock, never waits
  for acc in
    select a.profile_id from push_accounts a
     where exists (select 1 from push_devices d where d.profile_id = a.profile_id and d.disabled_at is null and d.last_seen > now() - interval '30 days')
     order by a.dirty desc, a.checked_at nulls first
     limit greatest(1, least(coalesce(p_accounts, 200), 1000))
  loop
    if not pg_try_advisory_xact_lock(hashtext('push_badge'), hashtext(acc.profile_id::text)) then continue; end if;
    cnt := push_unread_count(acc.profile_id);
    for dev in select d.* from push_devices d where d.profile_id = acc.profile_id and d.disabled_at is null and d.last_seen > now() - interval '30 days' loop
      -- the clear set: alerts this device was given whose content has been read (or is gone), not yet cleared
      select coalesce(jsonb_agg(c.item order by c.id), '[]'::jsonb), array_agg(c.id) into items, ids from (
        select o.id, case when o.kind = 'n' then jsonb_build_object('n', o.notice_id, 'r', o.rev) else jsonb_build_object('c', o.match_id, 's', o.seq) end as item
          from push_outbox o
         where o.installation = dev.installation and o.status = 'sent' and o.kind in ('n', 'c') and o.cleared_at is null
           and o.profile_id = acc.profile_id
           and (o.clear_job is null or not exists (select 1 from push_outbox j where j.id = o.clear_job and j.status = 'pending'))
           and o.sent_at > now() - interval '7 days'
           and ((o.kind = 'n' and not exists (select 1 from notifications n where n.id = o.notice_id and (n.read_at is null or n.rev < o.rev)))
             or (o.kind = 'c' and (not conversation_access(o.match_id, acc.profile_id)
                                   or coalesce((select r.read_seq from conversation_reads r where r.profile_id = acc.profile_id and r.match_id = o.match_id), 0) >= o.seq)))
         order by o.id limit 50) c;
      if dev.badge_sent is distinct from cnt or jsonb_array_length(items) > 0 then
        update push_accounts set g = g + 1 where profile_id = acc.profile_id returning g into newg;
        insert into push_outbox (installation, profile_id, kind, g, badge, clear) values (dev.installation, acc.profile_id, 'r', newg, cnt, items)
        returning id into jid;
        if ids is not null then update push_outbox set clear_job = jid where id = any(ids); end if;
        update push_devices set badge_sent = cnt, g_sent = newg where installation = dev.installation;
        syncs := syncs + 1;
      end if;
    end loop;
    update push_accounts set dirty = false, checked_at = now() where profile_id = acc.profile_id;
  end loop;
  return next;
end $$;
revoke all on function push_prepare(int) from public, anon, authenticated;
grant execute on function push_prepare(int) to push_sender, service_role;

-- claim_push_work: due jobs, FOR UPDATE SKIP LOCKED, every authorisation RE-CHECKED NOW (§3.6, 4.4). A job that is no
-- longer allowed is finished as 'skipped' with its reason; it is never sent. Returns ready-to-send messages: the token,
-- the fixed text, the data payload, TTL, collapse key. A claimed job is held 2 minutes; if the sender dies, it is
-- claimed again (at least once to Expo, §3.11).
create or replace function claim_push_work(p_limit int default 100)
returns table (job_id bigint, token text, platform text, title text, body text, data jsonb, ttl int, collapse text, badge int)
language plpgsql security definer set search_path = public
  set lock_timeout = '1s' as $$
declare j record; d push_devices%rowtype; n notifications%rowtype; why text; cnt int; newg bigint; u record; pref push_settings%rowtype;
begin
  for j in
    select * from push_outbox o
     where o.status = 'pending' and o.next_attempt_at <= now() and o.not_before <= now()
       and (o.claimed_until is null or o.claimed_until < now())
     order by o.kind = 'r' desc, o.id
     limit greatest(1, least(coalesce(p_limit, 100), 500))
     for update skip locked
  loop
    why := null;
    select * into d from push_devices where installation = j.installation;
    select * into pref from push_settings where profile_id = j.profile_id;
    if not found then pref.messages := true; pref.games := true; pref.bookings := true; end if;
    if d.installation is null or d.profile_id <> j.profile_id then why := 'not_owner';
    elsif d.disabled_at is not null then why := 'device_disabled';
    elsif d.last_seen <= now() - interval '30 days' then why := 'lease_expired';
    elsif not push_session_exists(d.session_id) then why := 'session_gone';
    elsif push_account_closing(j.profile_id) then why := 'closing';
    elsif exists (select 1 from account_suspensions s where s.profile_id = j.profile_id) then why := 'suspended';
    elsif j.created_at < now() - interval '24 hours' and j.kind <> 'r' then why := 'expired';
    elsif j.kind = 'n' then
      select * into n from notifications where id = j.notice_id;
      if n.id is null then why := 'gone';
      elsif n.profile_id <> j.profile_id then why := 'not_owner';
      elsif n.read_at is not null then why := 'read';
      elsif n.rev <> j.rev then why := 'newer_rev';
      elsif (push_category(n.kind) = 'games' and not pref.games) or (push_category(n.kind) = 'bookings' and not pref.bookings) then why := 'preference';
      elsif n.actor_id is not null and exists (select 1 from player_blocks b where (b.blocker_id = n.profile_id and b.blocked_id = n.actor_id)
                                                                             or (b.blocker_id = n.actor_id and b.blocked_id = n.profile_id)) then why := 'blocked';
      elsif n.match_id is not null and exists (select 1 from match_hidden h where h.match_id = n.match_id and h.profile_id = n.profile_id) then why := 'hidden';
      elsif n.match_id is not null and push_category(n.kind) = 'games' and not exists (
              select 1 from matches m where m.id = n.match_id
                and (m.organizer_id = n.profile_id or exists (select 1 from match_players mp where mp.match_id = m.id and mp.profile_id = n.profile_id))) then why := 'not_member';
      end if;
    elsif j.kind = 'c' then
      if not pref.messages then why := 'preference';
      elsif not conversation_access(j.match_id, j.profile_id) then why := 'no_access';
      else
        select * into u from push_chat_unread(j.match_id, j.profile_id);
        if u.top_seq is null or u.top_seq < j.seq then why := 'read';
        elsif u.top_seq > j.seq and not exists (select 1 from push_outbox o where o.installation = j.installation and o.kind = 'c' and o.match_id = j.match_id and o.seq = u.top_seq) then
          update push_outbox set seq = u.top_seq where id = j.id;   -- the trailing send carries the latest
          j.seq := u.top_seq;
        end if;
      end if;
    end if;
    if why is not null then
      update push_outbox set status = 'skipped', skip_reason = why, claimed_until = null where id = j.id;
      continue;
    end if;
    update push_outbox set claimed_until = now() + interval '2 minutes', attempts = attempts + 1 where id = j.id;
    job_id := j.id; token := d.token; platform := d.platform; collapse := null; badge := null;
    if j.kind = 'r' then
      title := null; body := null; ttl := 0;
      badge := j.badge;
      data := jsonb_build_object('v', 1, 't', 'r', 'p', j.profile_id, 'g', j.g, 'badge', j.badge, 'clear', coalesce(j.clear, '[]'::jsonb));
    else
      -- the badge an alert carries is computed now, with a fresh generation (iOS applies it even when closed)
      cnt := push_unread_count(j.profile_id);
      insert into push_accounts as a (profile_id, g) values (j.profile_id, 1) on conflict (profile_id) do update set g = a.g + 1 returning g into newg;
      update push_devices set badge_sent = cnt, g_sent = newg where installation = d.installation;
      badge := cnt; title := 'MatchSlot'; ttl := 86400;
      if j.kind = 'n' then
        body := push_text(n.kind);
        collapse := 'n:' || n.id;
        data := jsonb_strip_nulls(jsonb_build_object('v', 1, 't', 'n', 'id', n.id, 'r', n.rev, 'k', n.kind, 'b', n.booking_id, 'm', n.match_id, 'p', j.profile_id, 'g', newg));
      else
        body := push_text('chat', coalesce(u.n, 1) > 1);
        collapse := 'c:' || j.match_id;
        data := jsonb_build_object('v', 1, 't', 'c', 'm', j.match_id, 's', j.seq, 'p', j.profile_id, 'g', newg);
      end if;
    end if;
    return next;
  end loop;
end $$;
revoke all on function claim_push_work(int) from public, anon, authenticated;
grant execute on function claim_push_work(int) to push_sender, service_role;

-- record_push_results: Expo's answers, by job. p_results: [{"job": id, "ok": true, "ticket": "..."} |
-- {"job": id, "ok": false, "error": "DeviceNotRegistered|MessageRateExceeded|...", "transient": bool}].
-- Transient errors retry with backoff (1, 5, 15, 60 min), at most 5 attempts, then 'failed'. Permanent errors never
-- retry. DeviceNotRegistered disables the device. A sync's ok marks its clear items cleared.
create or replace function record_push_results(p_results jsonb) returns int
language plpgsql security definer set search_path = public
  set lock_timeout = '1s' as $$
declare r jsonb; j push_outbox%rowtype; n int := 0; err text;
begin
  if jsonb_typeof(p_results) <> 'array' then raise exception 'bad_input'; end if;
  for r in select * from jsonb_array_elements(p_results) loop
    select * into j from push_outbox where id = (r->>'job')::bigint and status = 'pending' for update;
    if not found then continue; end if;
    n := n + 1;
    if (r->>'ok')::boolean then
      update push_outbox set status = 'sent', sent_at = now(), ticket_id = left(r->>'ticket', 100), claimed_until = null, error_code = null where id = j.id;
      if j.kind = 'r' then update push_outbox set cleared_at = now(), clear_job = null where clear_job = j.id; end if;
    else
      err := left(coalesce(r->>'error', 'unknown'), 60);
      if err = 'DeviceNotRegistered' then
        update push_devices set disabled_at = now(), disabled_reason = 'device_not_registered' where installation = j.installation;
        update push_outbox set status = 'failed', error_code = err, claimed_until = null where id = j.id;
      elsif coalesce((r->>'transient')::boolean, false) and j.attempts < 5 then
        update push_outbox set error_code = err, claimed_until = null,
               next_attempt_at = now() + (array[interval '1 minute', interval '5 minutes', interval '15 minutes', interval '60 minutes'])[least(greatest(j.attempts, 1), 4)]
         where id = j.id;
      else
        update push_outbox set status = 'failed', error_code = err, claimed_until = null where id = j.id;
      end if;
      if j.kind = 'r' then
        update push_outbox set clear_job = null where clear_job = j.id;                     -- eligible again
        update push_devices set badge_sent = null where installation = j.installation;      -- force the next sync
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function record_push_results(jsonb) from public, anon, authenticated;
grant execute on function record_push_results(jsonb) to push_sender, service_role;

-- receipts: tickets older than 15 minutes, not yet checked (at most p_limit)
create or replace function push_receipts_due(p_limit int default 300) returns table (job_id bigint, ticket text)
language sql stable security definer set search_path = public as $$
  select id, ticket_id from push_outbox
   where ticket_id is not null and receipt_checked_at is null and sent_at < now() - interval '15 minutes' and sent_at > now() - interval '24 hours'
   order by sent_at limit greatest(1, least(coalesce(p_limit, 300), 1000));
$$;
revoke all on function push_receipts_due(int) from public, anon, authenticated;
grant execute on function push_receipts_due(int) to push_sender, service_role;

create or replace function record_push_receipts(p_receipts jsonb) returns int
language plpgsql security definer set search_path = public set lock_timeout = '1s' as $$
declare r jsonb; n int := 0; inst uuid;
begin
  if jsonb_typeof(p_receipts) <> 'array' then raise exception 'bad_input'; end if;
  for r in select * from jsonb_array_elements(p_receipts) loop
    update push_outbox set receipt_checked_at = now(), error_code = case when (r->>'ok')::boolean then error_code else left(r->>'error', 60) end
     where id = (r->>'job')::bigint and receipt_checked_at is null
     returning installation into inst;
    if found then
      n := n + 1;
      if r->>'error' = 'DeviceNotRegistered' then
        update push_devices set disabled_at = now(), disabled_reason = 'device_not_registered' where installation = inst and disabled_at is null;
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function record_push_receipts(jsonb) from public, anon, authenticated;
grant execute on function record_push_receipts(jsonb) to push_sender, service_role;

-- maintenance (the sender's run, and the 15-minute worker): batched deletes only, never TRUNCATE (§3.10 B3)
create or replace function push_maintenance() returns jsonb
language plpgsql security definer set search_path = public set lock_timeout = '1s' as $$
declare a int; b int; c int; e int;
begin
  delete from push_outbox where id in (select id from push_outbox where created_at < now() - interval '7 days' limit 5000);
  get diagnostics a = row_count;
  delete from notice_read_audit where id in (select id from notice_read_audit where read_at < now() - interval '30 days' limit 5000);
  get diagnostics b = row_count;
  delete from push_devices where installation in (select installation from push_devices where last_seen < now() - interval '90 days' limit 1000);
  get diagnostics c = row_count;
  delete from push_events where id in (select id from push_events where at < now() - interval '1 day' limit 5000);   -- never consumed (sender off)
  get diagnostics e = row_count;
  return jsonb_build_object('outbox', a, 'audit', b, 'devices', c, 'events', e);
end $$;
revoke all on function push_maintenance() from public, anon, authenticated;
grant execute on function push_maintenance() to push_sender, service_role;

-- health (admin or service): counts only
create or replace function push_health(out unsent_2min int, out failed_24h int, out disabled_24h int, out receipts_unchecked int,
                                       out audit_over_31d int, out events_waiting int)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin() then raise exception 'forbidden'; end if;
  select count(*) into unsent_2min from push_outbox where status = 'pending' and not_before < now() - interval '2 minutes';
  select count(*) into failed_24h from push_outbox where status = 'failed' and created_at > now() - interval '24 hours';
  select count(*) into disabled_24h from push_devices where disabled_at > now() - interval '24 hours';
  select count(*) into receipts_unchecked from push_outbox where ticket_id is not null and receipt_checked_at is null and sent_at < now() - interval '1 hour';
  select count(*) into audit_over_31d from notice_read_audit where read_at < now() - interval '31 days';
  select count(*) into events_waiting from push_events;
end $$;
revoke all on function push_health() from public, anon;
grant execute on function push_health() to authenticated, service_role, push_sender;
