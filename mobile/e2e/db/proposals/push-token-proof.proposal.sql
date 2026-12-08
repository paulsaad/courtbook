-- PROPOSAL (Aux, 8 Dec; P-801) for Main — NOT a migration. Applied only to the disposable local database
-- (stage 080i9pp in mobile/e2e/db/pins.json) to measure the design on Main's real 0124 functions.
--
-- Possession proof before a cross-account token move. Today (0124 with 0131 folded in) a registration of a token that
-- is live under ANOTHER account pauses that account at once ('token_moved'); a hostile claimant holding the victim's
-- token string can repeat it and keep the victim at 2.4 % reachability (harness WS7). Here the move happens only after
-- the claiming installation proves it RECEIVES pushes for that token:
--   1. register_push_device: a token live under another account → the caller's row is bound as usual but held
--      disabled ('pending_token_proof'); a random nonce (hash on the row, plain text in push_token_proofs, server only)
--      is queued as one silent push to that token. The other account is NOT paused, its queue NOT dropped.
--   2. The sender (Main's dispatcher) takes proofs with claim_push_proofs() and sends {v:1,t:"v",n:<nonce>} with no
--      title or body; record_push_proof_results() records tickets/errors.
--   3. The phone that actually holds the token receives the nonce and calls confirm_push_token(installation, secret,
--      nonce): only then are the other accounts' rows with that token paused ('token_moved') and their queues dropped,
--      and the caller's row enabled.
--   4. A proof lasts 10 minutes. At most 3 proofs per token per hour (the victim's phone receives at most 3 silent,
--      content-free pushes an hour from a hostile claimant; it shows nothing). Over the limit, the claim stays pending
--      with no new nonce; the next registration after the window issues one.
--   5. A pending row whose conflict has gone (no live row of another account with that token) is enabled on its own
--      next registration: there is nothing to take from anyone.
-- Same-account rows (a reinstall by the same person) are removed as before; take-over of an INSTALLATION still needs
-- its secret (unchanged). Nothing here sends anything.

alter table push_devices add column if not exists proof_hash bytea;
alter table push_devices add column if not exists proof_until timestamptz;

create table if not exists push_token_proofs (
  id            bigint generated always as identity primary key,
  installation  uuid not null references push_devices(installation) on delete cascade,
  profile_id    uuid not null,
  token         text not null,
  nonce         text not null,
  issued_at     timestamptz not null default now(),
  claimed_until timestamptz,
  status        text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'failed')),
  skip_reason   text,
  ticket_id     text,
  error_code    text
);
create index if not exists push_token_proofs_token_idx on push_token_proofs (token, issued_at);
-- the limit's own log: no foreign key, so deleting or re-creating installations never resets it (a claimant's own
-- earlier installations with the token are removed on each claim). Rows older than a day can be deleted by maintenance.
create table if not exists push_token_proof_log (token text not null, issued_at timestamptz not null default now());
create index if not exists push_token_proof_log_idx on push_token_proof_log (token, issued_at);
alter table push_token_proof_log enable row level security;
revoke all on push_token_proof_log from public, anon, authenticated;
alter table push_token_proofs enable row level security;
revoke all on push_token_proofs from public, anon, authenticated;

create or replace function register_push_device(p_installation uuid, p_token text, p_platform text, p_build text,
                                                p_rotate boolean default false, p_current_secret text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); sess uuid := push_session_id(); d push_devices%rowtype; secret text; bind boolean;
  newg bigint; cnt int; same_account boolean; conflict boolean; nonce text; proof text := null;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_installation is null or p_platform is null or p_platform not in ('ios', 'android')
     or p_token is null or char_length(p_token) > 200 or p_token !~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{8,180}\]$'
     or (p_build is not null and char_length(p_build) > 40) then
    raise exception 'bad_input';
  end if;
  if push_account_closing(me) then raise exception 'forbidden'; end if;

  -- one token's conflicting claims are decided one at a time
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

  delete from push_devices where token = p_token and installation <> p_installation and profile_id = me;
  -- PROPOSAL: another account's LIVE row with this token is never paused here; this claim waits for proof instead
  conflict := exists (select 1 from push_devices where token = p_token and installation <> p_installation
                                                  and profile_id <> me and disabled_at is null);
  if bind then
    secret := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    insert into push_devices as x (installation, profile_id, secret_hash, binding_id, session_id, owner_since, bound_at, last_seen,
                                   token, platform, build, badge_sent, g_sent, disabled_at, disabled_reason, proof_hash, proof_until)
    values (p_installation, me, sha256(convert_to(secret, 'UTF8')), gen_random_uuid(), sess, now(), now(), now(),
            p_token, p_platform, p_build, null, null, null, null, null, null)
    on conflict (installation) do update set
      profile_id = excluded.profile_id, secret_hash = excluded.secret_hash, binding_id = excluded.binding_id,
      session_id = excluded.session_id,
      owner_since = case when x.profile_id = excluded.profile_id then x.owner_since else now() end,
      bound_at = now(), last_seen = now(), token = excluded.token, platform = excluded.platform, build = excluded.build,
      badge_sent = null, g_sent = null, disabled_at = null, disabled_reason = null, proof_hash = null, proof_until = null;
    if found and not same_account then
      delete from push_outbox where installation = p_installation and profile_id <> me and status = 'pending';
    end if;
  else
    update push_devices set last_seen = now(), token = p_token, platform = p_platform, build = p_build,
                            disabled_at = case when (disabled_reason = 'device_not_registered' and token <> p_token) or disabled_reason = 'token_moved' then null else disabled_at end,
                            disabled_reason = case when (disabled_reason = 'device_not_registered' and token <> p_token) or disabled_reason = 'token_moved' then null else disabled_reason end
     where installation = p_installation;
  end if;

  if conflict then
    -- held until proven; a proof still valid is kept, else a new one (at most 3 per token per hour)
    select * into d from push_devices where installation = p_installation;
    if d.disabled_reason = 'pending_token_proof' and d.proof_until > now() and d.token = p_token then
      update push_devices set disabled_at = coalesce(disabled_at, now()) where installation = p_installation;
      proof := 'pending';
    elsif (select count(*) from push_token_proof_log where token = p_token and issued_at > now() - interval '1 hour') >= 3 then
      update push_devices set disabled_at = now(), disabled_reason = 'pending_token_proof', proof_hash = null, proof_until = null
       where installation = p_installation;
      proof := 'limited';
    else
      nonce := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
      update push_devices set disabled_at = now(), disabled_reason = 'pending_token_proof',
                              proof_hash = sha256(convert_to(nonce, 'UTF8')), proof_until = now() + interval '10 minutes'
       where installation = p_installation;
      insert into push_token_proofs (installation, profile_id, token, nonce) values (p_installation, me, p_token, nonce);
      insert into push_token_proof_log (token) values (p_token);
      proof := 'pending';
    end if;
    delete from push_outbox where installation = p_installation and status = 'pending';   -- nothing of ours to the token yet
  else
    -- no other account holds this token live any more: a waiting claim has nothing to take, so it is enabled
    update push_devices set disabled_at = null, disabled_reason = null, proof_hash = null, proof_until = null
     where installation = p_installation and disabled_reason = 'pending_token_proof';
  end if;

  insert into push_accounts as a (profile_id, g, dirty) values (me, 1, true)
  on conflict (profile_id) do update set g = a.g + 1
  returning g into newg;
  cnt := push_unread_count(me);
  update push_devices set badge_sent = cnt, g_sent = newg where installation = p_installation;
  return jsonb_build_object('device_secret', secret, 'badge', cnt, 'g', newg)
         || case when proof is null then '{}'::jsonb else jsonb_build_object('proof', proof) end;
end $$;
revoke all on function register_push_device(uuid, text, text, text, boolean, text) from public, anon;
grant execute on function register_push_device(uuid, text, text, text, boolean, text) to authenticated;

-- The phone that received the nonce. 'confirmed' moves the token; anything else changes nothing and says 'stale'.
create or replace function confirm_push_token(p_installation uuid, p_device_secret text, p_nonce text)
returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d push_devices%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_installation is null or p_device_secret is null or p_nonce is null or char_length(p_nonce) <> 64 then return 'stale'; end if;
  select * into d from push_devices where installation = p_installation;
  if not found then return 'stale'; end if;
  perform pg_advisory_xact_lock(hashtextextended('push_token:' || d.token, 0));
  select * into d from push_devices where installation = p_installation for update;
  if d.profile_id <> me or d.secret_hash <> sha256(convert_to(p_device_secret, 'UTF8'))
     or d.disabled_reason is distinct from 'pending_token_proof' or d.proof_until is null or d.proof_until <= now()
     or d.proof_hash <> sha256(convert_to(p_nonce, 'UTF8')) then
    return 'stale';
  end if;
  with moved as (
    update push_devices set disabled_at = now(), disabled_reason = 'token_moved'
     where token = d.token and installation <> d.installation and profile_id <> me and disabled_at is null
    returning installation)
  delete from push_outbox o using moved where o.installation = moved.installation and o.status = 'pending';
  update push_devices set disabled_at = null, disabled_reason = null, proof_hash = null, proof_until = null, last_seen = now()
   where installation = d.installation;
  update push_token_proofs set status = 'skipped', skip_reason = 'confirmed' where installation = d.installation and status = 'pending';
  return 'confirmed';
end $$;
revoke all on function confirm_push_token(uuid, text, text) from public, anon;
grant execute on function confirm_push_token(uuid, text, text) to authenticated;

-- The sender's side: silent, content-free proofs, only while the claim still waits and the token is unchanged.
create or replace function claim_push_proofs(p_limit int default 50)
returns table (job_id bigint, token text, platform text, data jsonb, ttl int)
language plpgsql security definer set search_path = public set lock_timeout = '1s' as $$
declare j record; d push_devices%rowtype;
begin
  for j in select * from push_token_proofs p where p.status = 'pending' and (p.claimed_until is null or p.claimed_until < now())
            order by p.id limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked
  loop
    select * into d from push_devices where installation = j.installation;
    if d.installation is null or d.profile_id <> j.profile_id or d.token <> j.token
       or d.disabled_reason is distinct from 'pending_token_proof' or d.proof_until <= now()
       or d.proof_hash is distinct from sha256(convert_to(j.nonce, 'UTF8')) then
      update push_token_proofs set status = 'skipped', skip_reason = 'stale' where id = j.id;
      continue;
    end if;
    update push_token_proofs set claimed_until = now() + interval '2 minutes' where id = j.id;
    job_id := j.id; token := j.token; platform := d.platform; ttl := 600;
    data := jsonb_build_object('v', 1, 't', 'v', 'n', j.nonce, 'p', j.profile_id);
    return next;
  end loop;
end $$;
revoke all on function claim_push_proofs(int) from public, anon, authenticated;
grant execute on function claim_push_proofs(int) to push_sender, service_role;

create or replace function record_push_proof_results(p_results jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    update push_token_proofs set status = case when (r->>'ok')::boolean then 'sent' else 'failed' end,
           ticket_id = r->>'ticket', error_code = left(r->>'error', 60), claimed_until = null
     where id = (r->>'job')::bigint and status = 'pending';
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function record_push_proof_results(jsonb) from public, anon, authenticated;
grant execute on function record_push_proof_results(jsonb) to push_sender, service_role;
