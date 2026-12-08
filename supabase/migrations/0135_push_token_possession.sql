-- 0135 (9 Dec, Main, WS12/WS13): P-801, push token possession. Local only, applied nowhere.
--
-- Threat: an ordinary account that has learned another installation's Expo push token (logs, a screenshot, a support
-- exchange; it is not a secret) registered it from its own installation. Under 0124/0131 that paused the owner's
-- installation ('token_moved') and bound the token to the claimant, so (a) the owner stopped receiving pushes until its
-- next app start, and could be kept paused by repeating the claim, and (b) the claimant's OWN notices were delivered to
-- the owner's phone (cross-account delivery of text the claimant partly controls).
--
-- Rule now: a token is proved by receiving a push. When the token is held by another account's LIVE installation, the
-- claimant's installation is bound with the token NOT proven; the owner is left untouched. A data-only challenge carrying
-- the claimant's installation id and a random nonce is sent to the token. Only the phone that holds the token receives
-- it, and only the claimant's app (proved by its own installation secret, issued by the server at bind) can turn it into
-- a proof: confirm_push_token(installation, device secret, nonce). Then, and only then, the other account's installation
-- with that token is paused ('token_moved') and its queued pushes dropped. A hostile claim's challenge lands on the
-- owner's phone, whose app ignores it (it is not its installation) — and if it answered, the server would refuse it
-- (the nonce belongs to another installation). Challenges: one pending per installation, 10 minutes each, limited per
-- token, account, installation and overall in a ledger no claimant action can delete (F-801-A, 9 Dec). Nothing is
-- delivered to an unproven installation (claim_push_work: 'unproven'). A row whose token moved to another account is
-- no longer proven and can come back only through its own proof (F-801-B, 9 Dec).
--
-- Unchanged: the same account's reinstall (its other installation with the token is replaced at once); an installation
-- take-over needs that installation's secret (0124); a dead holder (disabled, lease over, session gone) is paused at
-- once as before; forget_push_device needs the installation's secret.
-- PUSH-OFF (9 Dec): delivery has its own owner-only switch, 'off' by default (below): while off nothing is handed to
-- any sender and no challenge is issued. A1 (8 Dec): while off, register_push_device and confirm_push_token refuse with
-- 'push_disabled' and store nothing; forget_push_device (unregister) keeps working.
-- App contract (Aux): register_push_device may answer 'proof': 'pending' or 'limited'; a data-only push {t:'v', i, n}
-- whose i is the app's own installation id is answered with confirm_push_token(i, its device secret, n). Push stays OFF.
-- Reverse: supabase/rollback/0135_down.sql.

alter table push_devices add column if not exists token_proven boolean not null default true;

create table if not exists push_token_challenges (
  id uuid primary key default gen_random_uuid(),
  installation uuid not null references push_devices(installation) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  token text not null,
  nonce text not null check (nonce ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  failed_answers int not null default 0
);
create index if not exists push_token_challenges_token on push_token_challenges (token, created_at);
create index if not exists push_token_challenges_profile on push_token_challenges (profile_id, created_at);
create index if not exists push_token_challenges_installation on push_token_challenges (installation);
alter table push_token_challenges enable row level security;      -- no policy: no client role reads or writes it
revoke all on push_token_challenges from public, anon, authenticated;
grant select on push_token_challenges to service_role;
drop trigger if exists closed_account_lockout on push_token_challenges;
create trigger closed_account_lockout before insert or delete or update on push_token_challenges
  for each statement execute function refuse_writes_by_closed_account();

-- F-801-A (9 Dec, Aux #363): the hourly limits were counted in push_token_challenges, whose rows are deleted (cascade)
-- with the claimant's previous installations, and installation ids are the client's to choose: a fresh installation per
-- claim reset the counts (8 silent challenges an hour measured). The limits are now counted in this ledger, which no
-- installation, challenge or account row refers to, so nothing a claimant does removes its entries. Hashed token.
-- Pruned after 2 days by push_maintenance.
create table if not exists push_challenge_ledger (
  id bigserial primary key,
  token_hash bytea not null,
  profile_id uuid not null,
  installation uuid not null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists push_challenge_ledger_token on push_challenge_ledger (token_hash, created_at);
create index if not exists push_challenge_ledger_profile on push_challenge_ledger (profile_id, created_at);
create index if not exists push_challenge_ledger_installation on push_challenge_ledger (installation, created_at);
create index if not exists push_challenge_ledger_at on push_challenge_ledger (created_at);
alter table push_challenge_ledger enable row level security;      -- no policy: no client role reads or writes it
revoke all on push_challenge_ledger from public, anon, authenticated;
revoke all on sequence push_challenge_ledger_id_seq from public, anon, authenticated;

-- F-801-B (9 Dec, Aux #363): a row paused because its token moved to another account kept token_proven, so a heartbeat
-- or a new session of the old installation made it live again with no proof (two accounts live on one phone). A moved
-- token is no longer proven: the old installation may come back only by proving the token again like any claimant.
update push_devices set token_proven = false where disabled_reason = 'token_moved' and token_proven;

alter table push_outbox add column if not exists challenge uuid references push_token_challenges(id) on delete cascade;
alter table push_outbox drop constraint if exists push_outbox_kind_check;
alter table push_outbox add constraint push_outbox_kind_check check (kind = any (array['n', 'c', 'r', 'v']));
alter table push_outbox drop constraint if exists push_outbox_check;
alter table push_outbox add constraint push_outbox_check check (
     (kind = 'n' and notice_id is not null and rev is not null) or (kind = 'c' and match_id is not null and seq is not null)
  or (kind = 'r' and g is not null) or (kind = 'v' and challenge is not null));

-- PUSH-OFF (9 Dec, qualification): delivery has its own switch in the database, 'off' until an owner-run, separately
-- authorized step. While off: claim_push_work hands nothing to any sender (whatever the deployment's settings), and
-- register_push_device issues no possession challenge (no silent push queued, no ledger entry; the app is told
-- 'proof: pending' as it would be until its challenge arrives). Only the database owner can change the setting: the
-- website's service key, the sender's role and every client role are refused, as for 'legacy_booking' (0133).
insert into app_settings (key, value) values ('push_delivery', 'off') on conflict (key) do nothing;
create or replace function push_delivery_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'push_delivery'), 'off') = 'on' $$;
revoke all on function push_delivery_on() from public, anon, authenticated, service_role;
-- no grant: only the owner's functions (claim_push_work, register_push_device) read it
create or replace function push_delivery_setting_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if (tg_op <> 'INSERT' and old.key = 'push_delivery') or (tg_op <> 'DELETE' and new.key = 'push_delivery') then
    if current_user in ('anon', 'authenticated', 'service_role', 'push_sender') then
      raise exception 'push_delivery_owner_only' using errcode = '42501';
    end if;
    if tg_op <> 'DELETE' and new.value not in ('on', 'off') then raise exception 'push_delivery_value'; end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists app_settings_push_delivery_guard on app_settings;
create trigger app_settings_push_delivery_guard before insert or update or delete on app_settings
  for each row execute function push_delivery_setting_guard();

CREATE OR REPLACE FUNCTION public.register_push_device(p_installation uuid, p_token text, p_platform text, p_build text, p_rotate boolean DEFAULT false, p_current_secret text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me uuid := auth.uid(); sess uuid := push_session_id(); d push_devices%rowtype; secret text; bind boolean;
  newg bigint; cnt int; same_account boolean;
  contested boolean; ch uuid; proof text := null;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  -- A1 (8 Dec, Aux PO-f): while delivery is off, push is off for registration too. Nothing is stored (no installation,
  -- no token, no account link), no challenge, no ledger entry: a new device, a token refresh, a transfer between
  -- accounts and a reused stale installation secret are all refused the same way. forget_push_device stays open, so a
  -- phone can always remove what an earlier build registered.
  if not push_delivery_on() then raise exception 'push_disabled'; end if;
  if p_installation is null or p_platform is null or p_platform not in ('ios', 'android')
     or p_token is null or char_length(p_token) > 200 or p_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,180}\]$'
     or (p_build is not null and char_length(p_build) > 40) then
    raise exception 'bad_input';
  end if;
  if push_account_closing(me) then raise exception 'forbidden'; end if;
  -- F-801 (9 Dec): one claim at a time per account, then per token (this order everywhere): the limits below are
  -- checked and spent atomically, and two proofs or claims on one token cannot interleave
  perform pg_advisory_xact_lock(hashtextextended('push_account:' || me::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('push_token:' || p_token, 0));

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
  -- 0135 (P-801): a token is not a secret. Another account's LIVE installation holding it (enabled, seen within 30 days,
  -- its auth session still there) is left exactly as it is: not paused, not removed, not rebound. The caller's
  -- installation is bound with the token NOT proven: nothing is delivered to it until the phone that holds the token
  -- answers a data-only challenge (confirm_push_token). A dead holder (disabled, lease over, session gone) is paused as
  -- before: there is nobody left to protect.
  -- (9 Dec) only a PROVEN holder is protected: an unproven claim (a hostile one, or an old installation whose token
  -- moved, F-801-B) never makes the next claimant prove, and is paused below like any dead holder
  contested := exists (select 1 from push_devices o where o.token = p_token and o.installation <> p_installation and o.profile_id <> me
                         and o.token_proven
                         and o.disabled_at is null and o.last_seen > now() - interval '30 days'
                         and (o.session_id is null or to_regclass('auth.sessions') is null or push_session_exists(o.session_id)));
  if not contested then
    with moved as (
      update push_devices set disabled_at = now(), disabled_reason = 'token_moved', token_proven = false   -- F-801-B
       where token = p_token and installation <> p_installation and profile_id <> me and disabled_at is null
         and token_proven   -- (9 Dec) a pending claim is not live and is left to its own proof (R12e)
      returning installation)
    delete from push_outbox o using moved where o.installation = moved.installation and o.status = 'pending';
  end if;
  if bind then
    secret := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');   -- 64 hex, ~244 random bits
    insert into push_devices as x (installation, profile_id, secret_hash, binding_id, session_id, owner_since, bound_at, last_seen,
                                   token, platform, build, badge_sent, g_sent, disabled_at, disabled_reason, token_proven)
    values (p_installation, me, sha256(convert_to(secret, 'UTF8')), gen_random_uuid(), sess, now(), now(), now(),
            p_token, p_platform, p_build, null, null, null, null, not contested)
    on conflict (installation) do update set
      profile_id = excluded.profile_id, secret_hash = excluded.secret_hash, binding_id = excluded.binding_id,
      session_id = excluded.session_id,
      owner_since = case when x.profile_id = excluded.profile_id then x.owner_since else now() end,
      bound_at = now(), last_seen = now(), token = excluded.token, platform = excluded.platform, build = excluded.build,
      badge_sent = null, g_sent = null, disabled_at = null, disabled_reason = null,
      -- 0135: a token this installation already proved stays proven; a new or contested one waits for its proof
      token_proven = case when x.token = excluded.token and x.token_proven and x.profile_id = excluded.profile_id then true else excluded.token_proven end;
    -- a take-over: nothing queued for the previous account may reach this phone
    if found and not same_account then
      delete from push_outbox where installation = p_installation and profile_id <> me and status = 'pending';
    end if;
  else
    -- 0131: a heartbeat (same account, same session) re-enables the row after 'token_moved'. F-801-B: such a row is no
    -- longer proven (the move cleared it), so it is re-enabled UNPROVEN: nothing but its own challenge reaches it, and
    -- the challenge reaches whichever phone holds the token; only that phone's app can answer for its own installation.
    update push_devices set last_seen = now(), token = p_token, platform = p_platform, build = p_build,
                            token_proven = case when token = p_token then token_proven else not contested end,
                            disabled_at = case when (disabled_reason = 'device_not_registered' and token <> p_token) or disabled_reason = 'token_moved' then null else disabled_at end,
                            disabled_reason = case when (disabled_reason = 'device_not_registered' and token <> p_token) or disabled_reason = 'token_moved' then null else disabled_reason end
     where installation = p_installation;
  end if;
  -- 0135: an unproven token gets a challenge: one pending at a time per installation, within the ledger's limits
  -- (a hostile account cannot use this to flood someone's phone with silent pushes)
  if exists (select 1 from push_devices where installation = p_installation and not token_proven) then
    proof := 'pending';
    if push_delivery_on() and not exists (select 1 from push_token_challenges c where c.installation = p_installation and c.token = p_token
                     and c.confirmed_at is null and c.expires_at > now()) then   -- PUSH-OFF: no challenge while delivery is off
      -- F-801-A: counted in the ledger (no claimant action deletes it). Per token: 3 an hour, 10 a day (the phone that
      -- holds it, whoever claims). Per account: 5 an hour, 20 a day. Per installation: 3 an hour. All accounts: 300 an hour.
      if (select count(*) from push_challenge_ledger l where l.token_hash = sha256(convert_to(p_token, 'UTF8')) and l.created_at > now() - interval '1 hour') >= 3
         or (select count(*) from push_challenge_ledger l where l.token_hash = sha256(convert_to(p_token, 'UTF8')) and l.created_at > now() - interval '1 day') >= 10
         or (select count(*) from push_challenge_ledger l where l.profile_id = me and l.created_at > now() - interval '1 hour') >= 5
         or (select count(*) from push_challenge_ledger l where l.profile_id = me and l.created_at > now() - interval '1 day') >= 20
         or (select count(*) from push_challenge_ledger l where l.installation = p_installation and l.created_at > now() - interval '1 hour') >= 3
         or (select count(*) from push_challenge_ledger l where l.created_at > now() - interval '1 hour') >= 300 then
        proof := 'limited';
      else
        insert into push_challenge_ledger (token_hash, profile_id, installation) values (sha256(convert_to(p_token, 'UTF8')), me, p_installation);
        insert into push_token_challenges (installation, profile_id, token, nonce, expires_at)
        values (p_installation, me, p_token, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), now() + interval '10 minutes')
        returning id into ch;
        insert into push_outbox (installation, profile_id, kind, challenge, status, not_before, next_attempt_at)
        values (p_installation, me, 'v', ch, 'pending', now(), now());
      end if;
    end if;
  end if;
  insert into push_accounts as a (profile_id, g, dirty) values (me, 1, true)
  on conflict (profile_id) do update set g = a.g + 1
  returning g into newg;
  cnt := push_unread_count(me);
  update push_devices set badge_sent = cnt, g_sent = newg where installation = p_installation;
  -- 0135: 'proof' only when the token is waiting for its proof ('pending') or its challenges are spent for now ('limited')
  return jsonb_build_object('device_secret', secret, 'badge', cnt, 'g', newg)
         || case when proof is null then '{}'::jsonb else jsonb_build_object('proof', proof) end;
end $function$;

CREATE OR REPLACE FUNCTION public.claim_push_work(p_limit integer DEFAULT 100)
 RETURNS TABLE(job_id bigint, token text, platform text, title text, body text, data jsonb, ttl integer, collapse text, badge integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET lock_timeout TO '1s'
AS $function$
declare j record; d push_devices%rowtype; n notifications%rowtype; why text; cnt int; newg bigint; u record; pref push_settings%rowtype;
  ch push_token_challenges%rowtype;
begin
  if not push_delivery_on() then return; end if;   -- PUSH-OFF: nothing is handed to any sender while delivery is off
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
    ch := null;
    if j.kind = 'v' then select * into ch from push_token_challenges where id = j.challenge; end if;
    if d.installation is null or d.profile_id <> j.profile_id then why := 'not_owner';
    -- 0135 (P-801): nothing but its own challenge reaches an installation whose token is not proven
    elsif j.kind <> 'v' and not d.token_proven then why := 'unproven';
    elsif j.kind = 'v' and (ch.id is null or ch.confirmed_at is not null) then why := 'gone';
    elsif j.kind = 'v' and (ch.expires_at <= now() or ch.installation <> d.installation or ch.token <> d.token or ch.profile_id <> j.profile_id) then why := 'expired';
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
    if j.kind = 'v' then
      -- 0135: a data-only challenge to the token: the claiming installation and the nonce, nothing else; short-lived
      title := null; body := null; ttl := 600; badge := null;
      data := jsonb_build_object('v', 1, 't', 'v', 'i', ch.installation, 'n', ch.nonce);
    elsif j.kind = 'r' then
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
end $function$;

-- the proof: the claimant's app, signed in as the claimant, with its own installation secret and the nonce that reached
-- the phone holding the token
create or replace function public.confirm_push_token(p_installation uuid, p_device_secret text, p_nonce text)
returns text
language plpgsql
security definer
set search_path = public
set lock_timeout = '1s'
as $function$
declare me uuid := auth.uid(); d push_devices%rowtype; ch push_token_challenges%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not push_delivery_on() then raise exception 'push_disabled'; end if;   -- A1 (8 Dec): nothing is proven while off
  if p_installation is null or p_device_secret is null or p_device_secret !~ '^[0-9a-f]{64}$'
     or p_nonce is null or p_nonce !~ '^[0-9a-f]{64}$' then return 'mismatch'; end if;
  -- F-801 (9 Dec): the token's lock first, as register_push_device takes it (account, then token): a proof and a claim
  -- or another proof on the same token are serialised, never interleaved or deadlocked
  select * into d from push_devices where installation = p_installation;
  if not found then return 'mismatch'; end if;
  perform pg_advisory_xact_lock(hashtextextended('push_token:' || d.token, 0));
  select * into d from push_devices where installation = p_installation for update;
  if not found or d.profile_id <> me or d.secret_hash <> sha256(convert_to(p_device_secret, 'UTF8')) then return 'mismatch'; end if;
  if d.token_proven then return 'not_pending'; end if;
  select * into ch from push_token_challenges
   where installation = p_installation and token = d.token and confirmed_at is null
   order by created_at desc limit 1 for update;
  if not found then return 'not_pending'; end if;
  if ch.expires_at <= now() then return 'expired'; end if;
  if ch.nonce <> p_nonce then
    update push_token_challenges set failed_answers = failed_answers + 1 where id = ch.id;
    return 'mismatch';
  end if;
  update push_token_challenges set confirmed_at = now() where id = ch.id;
  update push_devices set token_proven = true where installation = p_installation;
  -- now, and only now, the other account's installation with this token stops receiving
  with moved as (
    update push_devices set disabled_at = now(), disabled_reason = 'token_moved', token_proven = false   -- F-801-B
     where token = d.token and installation <> p_installation and profile_id <> me and disabled_at is null
    returning installation)
  delete from push_outbox o using moved where o.installation = moved.installation and o.status = 'pending';
  -- F-801-B: another account's row with this token that was already paused for another reason (receipts) is no longer
  -- proven either: it can never come back live on this token without its own proof
  update push_devices set token_proven = false
   where token = d.token and installation <> p_installation and profile_id <> me and token_proven;
  return 'proven';
end $function$;
revoke all on function public.confirm_push_token(uuid, text, text) from public, anon;
grant execute on function public.confirm_push_token(uuid, text, text) to authenticated, service_role;

-- ------------------------------------------------------------------ retention (WS24 R24-1, R24-2; 9 Dec)
-- push_maintenance (0124), which the deletion-retry schedule runs whether or not push is activated, also:
--   R24-1 prunes possession challenges older than a day (they are spent after 10 minutes; before, they stayed for as
--         long as the device lived), and
--   R24-2 removes the devices (cascading to their outbox rows and challenges) and the read provenance of any account
--         whose closure has started or finished. push_forget_closing does this at once when an account starts
--         closing, but best effort (it swallows a lock timeout so that the closure never fails because of push).
-- Batched like the rest. Same signature, owner, grants; two more counts in the answer (callers read it as a map).
create or replace function push_maintenance() returns jsonb
language plpgsql security definer set search_path = public set lock_timeout = '1s' as $$
declare a int; b int; c int; e int; f int; g int; h int;
begin
  delete from push_outbox where id in (select id from push_outbox where created_at < now() - interval '7 days' limit 5000);
  get diagnostics a = row_count;
  delete from notice_read_audit where id in (select id from notice_read_audit where read_at < now() - interval '30 days' limit 5000);
  get diagnostics b = row_count;
  delete from push_devices where installation in (select installation from push_devices where last_seen < now() - interval '90 days' limit 1000);
  get diagnostics c = row_count;
  delete from push_events where id in (select id from push_events where at < now() - interval '1 day' limit 5000);   -- never consumed (sender off)
  get diagnostics e = row_count;
  delete from push_token_challenges where id in (select id from push_token_challenges where created_at < now() - interval '1 day' limit 5000);
  get diagnostics f = row_count;
  delete from push_challenge_ledger where id in (select id from push_challenge_ledger where created_at < now() - interval '2 days' limit 5000);
  delete from push_devices where installation in (
    select d.installation from push_devices d
     where exists (select 1 from account_deletions x where x.subject_id = d.profile_id and x.status <> 'cancelled') limit 1000);
  get diagnostics g = row_count;
  delete from notice_read_audit where id in (
    select r.id from notice_read_audit r
     where exists (select 1 from account_deletions x where x.subject_id = r.profile_id and x.status <> 'cancelled') limit 5000);
  get diagnostics h = row_count;
  return jsonb_build_object('outbox', a, 'audit', b, 'devices', c, 'events', e, 'challenges', f, 'closing_devices', g, 'closing_audit', h);
end $$;
revoke all on function push_maintenance() from public, anon, authenticated;
grant execute on function push_maintenance() to push_sender, service_role;
