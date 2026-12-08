-- Reverse of 0135: register_push_device and claim_push_work as they were (catalogue of a database at 0134, byte for
-- byte), push_maintenance as 0124 defined it (9 Dec, R24), confirm_push_token, the challenge table and the outbox
-- column dropped, the outbox checks as before. Any
-- unproven installation is removed with its queued work (it never received anything), and pending challenge jobs go.
delete from push_outbox where kind = 'v';
delete from push_devices where not token_proven;
drop function public.confirm_push_token(uuid, text, text);
alter table push_outbox drop constraint push_outbox_check;
alter table push_outbox drop constraint push_outbox_kind_check;
alter table push_outbox drop column challenge;
alter table push_outbox add constraint push_outbox_kind_check check (kind = any (array['n'::text, 'c'::text, 'r'::text]));
alter table push_outbox add constraint push_outbox_check check ((((kind = 'n'::text) and (notice_id is not null) and (rev is not null)) or ((kind = 'c'::text) and (match_id is not null) and (seq is not null)) or ((kind = 'r'::text) and (g is not null))));
-- push_maintenance as 0124 defined it (catalogue of a database at 0134, byte for byte), same grants
CREATE OR REPLACE FUNCTION public.push_maintenance()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET lock_timeout TO '1s'
AS $function$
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
end $function$;
revoke all on function public.push_maintenance() from public, anon, authenticated;
grant execute on function public.push_maintenance() to push_sender, service_role;

drop trigger if exists app_settings_push_delivery_guard on app_settings;
drop function if exists push_delivery_setting_guard();
delete from app_settings where key = 'push_delivery';
drop function if exists push_delivery_on();
drop table if exists push_challenge_ledger;
drop table push_token_challenges;
CREATE OR REPLACE FUNCTION public.register_push_device(p_installation uuid, p_token text, p_platform text, p_build text, p_rotate boolean DEFAULT false, p_current_secret text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.claim_push_work(p_limit integer DEFAULT 100)
 RETURNS TABLE(job_id bigint, token text, platform text, title text, body text, data jsonb, ttl integer, collapse text, badge integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET lock_timeout TO '1s'
AS $function$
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
end $function$;

alter table push_devices drop column token_proven;
