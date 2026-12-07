-- Undo 0131: register_push_device as 0124 defined it (a token removes every other installation holding it). One
-- transaction. Rows paused as 'token_moved' stay paused until their own next registration (0124 does not re-enable
-- them on a heartbeat): run the update below only if Paul approves resuming them all at once.
--   update push_devices set disabled_at = null, disabled_reason = null where disabled_reason = 'token_moved';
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

  delete from push_devices where token = p_token and installation <> p_installation;   -- one row per token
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
    update push_devices set last_seen = now(), token = p_token, platform = p_platform, build = p_build,
                            disabled_at = case when disabled_reason = 'device_not_registered' and token <> p_token then null else disabled_at end,
                            disabled_reason = case when disabled_reason = 'device_not_registered' and token <> p_token then null else disabled_reason end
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
