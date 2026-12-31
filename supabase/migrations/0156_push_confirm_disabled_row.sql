-- 0156 — push token possession, final hardening P8f (Main, 17 Dec; Aux's finding on #510, reproduced on s10). Stage s11 = 0156.
-- The defect (0135): two other accounts X and Y claim a token that account Z holds, and each answers its OWN valid
-- challenge. The F-801 token lock serialises the two proofs, but the second one still succeeded on a row that the first
-- proof had just disabled ('token_moved'), and then disabled the first: both were told 'proven' and no row stayed live on
-- the token (11/11 rounds, sequential and parallel). It failed closed (nothing reached a wrong account), but the phone got
-- no push until the app's next registration, after being told 'proven'.
-- The fix: confirm_push_token refuses to prove a disabled row ('not_pending', one of the four answers the installed app
-- already handles). Same body as 0135 otherwise; same signature, owner, settings and grants. No app change, no other
-- function, no data change. Push delivery stays OFF on staging (push_delivery 'off'): this changes nothing that runs today.
-- No BEGIN or COMMIT of its own (applied with psql -1).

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
  -- P8f (0156): a row that another account's proof has moved off this token (or that is paused for any other reason)
  -- cannot be proven: the first valid proof wins; the later claimant is told 'not_pending' and is challenged again at
  -- its next registration (register_push_device re-enables a 'token_moved' row unproven)
  if d.disabled_at is not null then return 'not_pending'; end if;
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

-- closing check: the reviewed body is in place, the grants are exactly 0135's, and the client-callable set is unchanged
do $$
declare src text; n int;
begin
  select prosrc into src from pg_proc where oid = 'public.confirm_push_token(uuid,text,text)'::regprocedure;
  if position('if d.disabled_at is not null then return ''not_pending''; end if;' in src) = 0 then
    raise exception '0156: confirm_push_token does not refuse a disabled row';
  end if;
  if has_function_privilege('anon', 'public.confirm_push_token(uuid,text,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.confirm_push_token(uuid,text,text)', 'execute')
     or not has_function_privilege('service_role', 'public.confirm_push_token(uuid,text,text)', 'execute') then
    raise exception '0156: confirm_push_token grants are not 0135''s';
  end if;
  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  if n <> 286 then raise exception '0156: % functions a client role can execute, expected 286', n; end if;
end $$;
