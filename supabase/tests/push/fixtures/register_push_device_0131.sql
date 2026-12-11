-- register_push_device as in force before 0135 (0124 with 0131's token rule): the P-801 behaviour. CONTROL=noproof.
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
end $function$

;
