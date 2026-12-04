-- 0112 (draft): Sign in with Apple token revocation on account deletion FROM EVERY PLATFORM (design approved in
-- principle 3 Dec, "designs for review: photo pre-approval and Apple revocation from every platform"). Applied nowhere;
-- nothing is configured; the feature stays off until APPLE_* and APPLE_TOKEN_KEY are set with Paul's approval.
-- Registry: docs/migrations/REGISTRY.md (0112 reserved for this).
--
-- What the database holds and enforces (the server does the cryptography; the key is never in the database):
--   apple_tokens: one row per (account, Apple user id): the Apple refresh token ENCRYPTED by the server (AES-256-GCM,
--   key APPLE_TOKEN_KEY in the hosting environment only; key_id names the key; the ciphertext is bound to the row by
--   additional data profile_id:apple_sub). Row security on, NO grant to any application role: reached only through
--   the server functions below, which only the server key may call. No foreign key: when the account is deleted the
--   row must outlive it, for at most 72 hours, so the revocation can still be retried.
--   Identity binding is checked by the server before storing (the verified Apple id token's `sub` must be an Apple
--   identity already linked to the caller's account); the store function additionally refuses a closing account.
--
-- Lifecycle (retention: minimum):
--   stored   at an Apple sign-in or connection on iOS (POST /api/account/apple-token); replaced by a newer one;
--   due      when the account's deletion reaches its data step (trigger below; the pipeline also asks before it
--            removes the sign-in): revoke_after = now, revoke_deadline = now + 72 h;
--   revoked  → the row is deleted at once; Apple answers that the token is already invalid → deleted too;
--   retried  Apple unavailable → attempts + 1, next attempt with backoff (2, 4, 8 … minutes, at most 6 h);
--   expired  past the deadline → deleted (the server alerts; the person was told how to remove the app themselves);
--   unlinked apple_token_forget (an Apple identity removed from the account) → deleted.
-- Deletion never waits for Apple: none of this blocks any deletion step.
-- Pausing capture in a shared environment (forward recovery, never an undo): supabase/recovery/0112_pause_capture.sql
-- sets app_settings.apple_token_capture_paused = 'on'; storing is refused, while due revocations, retries and the
-- 72-hour expiry continue unchanged. Resume: 0112_resume_capture.sql.
-- Idempotent. Undo: supabase/rollback/0112_down.sql, LOCAL DEVELOPMENT ONLY (an explicit acknowledgement, as 0111's;
-- refuses while a revocation is due: those tokens must be revoked first).

create table if not exists apple_tokens (
  id               uuid primary key default gen_random_uuid(),
  profile_id       uuid not null,
  apple_sub        text not null check (length(apple_sub) between 1 and 255),
  ciphertext       bytea not null check (octet_length(ciphertext) between 17 and 8192),
  nonce            bytea not null check (octet_length(nonce) = 12),
  key_id           text not null check (key_id ~ '^[a-z0-9_-]{1,32}$'),
  created_at       timestamptz not null default now(),
  revoke_after     timestamptz,
  revoke_deadline  timestamptz,
  attempts         int not null default 0 check (attempts >= 0),
  next_attempt_at  timestamptz,
  lease_until      timestamptz,
  last_error       text check (last_error is null or last_error ~ '^[a-z_]{1,40}$'),
  unique (profile_id, apple_sub),
  check ((revoke_after is null) = (revoke_deadline is null)),
  check (revoke_after is null or next_attempt_at is not null)
);
alter table apple_tokens enable row level security;    -- no policy
revoke all on apple_tokens from public, anon, authenticated, service_role;

-- The server stores (or replaces) the token of a verified, bound Apple identity. Refused for a closing account.
create or replace function apple_token_store(p_profile uuid, p_sub text, p_ciphertext bytea, p_nonce bytea, p_key_id text)
returns text language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;          -- the server only (service key, no user)
  if p_profile is null or p_sub is null or p_ciphertext is null or p_nonce is null or p_key_id is null then raise exception 'bad_request'; end if;
  perform 1 from profiles where id = p_profile for key share;                    -- serialises with closing (0086)
  if not found then raise exception 'not_found'; end if;
  if deletion_requested(p_profile) then raise exception 'account_closed'; end if;
  -- forward recovery (supabase/recovery/0112_pause_capture.sql): new tokens refused; revocations and expiry carry on
  if exists (select 1 from app_settings where key = 'apple_token_capture_paused' and value = 'on') then raise exception 'capture_paused'; end if;
  insert into apple_tokens (profile_id, apple_sub, ciphertext, nonce, key_id)
  values (p_profile, p_sub, p_ciphertext, p_nonce, p_key_id)
  on conflict (profile_id, apple_sub) do update
    set ciphertext = excluded.ciphertext, nonce = excluded.nonce, key_id = excluded.key_id, created_at = now(),
        attempts = 0, last_error = null
    where apple_tokens.revoke_after is null;                                     -- never replace one that is being revoked
  get diagnostics n = row_count;
  return case when n = 1 then 'stored' else 'being_revoked' end;
end $$;

-- Revocation becomes due for every stored token of an account (deletion's data step, or the pipeline before D).
create or replace function apple_token_begin_revocation(p_profile uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  update apple_tokens set revoke_after = now(), revoke_deadline = now() + interval '72 hours', next_attempt_at = now()
  where profile_id = p_profile and revoke_after is null;
  select count(*) into n from apple_tokens where profile_id = p_profile and revoke_after is not null;
  return n;
end $$;

-- Due tokens, leased for 2 minutes so two runs never revoke the same one at once (one account, or any).
create or replace function apple_token_claim(p_profile uuid default null, p_limit int default 20)
returns table (id uuid, profile_id uuid, apple_sub text, ciphertext bytea, nonce bytea, key_id text)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  return query
  with due as (
    select t.id from apple_tokens t
    where t.revoke_after is not null and t.next_attempt_at <= now() and t.revoke_deadline > now()
      and (t.lease_until is null or t.lease_until < now()) and (p_profile is null or t.profile_id = p_profile)
    order by t.next_attempt_at limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  )
  update apple_tokens t set lease_until = now() + interval '2 minutes' from due where t.id = due.id
  returning t.id, t.profile_id, t.apple_sub, t.ciphertext, t.nonce, t.key_id;
end $$;

-- The outcome of one attempt. 'revoked' / 'invalid_token' → deleted. 'retry' → backoff, or deleted past the deadline.
create or replace function apple_token_result(p_id uuid, p_outcome text, p_error text default null) returns text
language plpgsql security definer set search_path = public as $$
declare t apple_tokens%rowtype;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  if p_id is null then raise exception 'bad_request'; end if;
  if p_outcome is null or p_outcome not in ('revoked', 'invalid_token', 'retry') then raise exception 'bad_outcome'; end if;
  select * into t from apple_tokens where id = p_id for update;
  if not found then return 'gone'; end if;
  if t.revoke_after is null then raise exception 'not_due'; end if;
  if p_outcome in ('revoked', 'invalid_token') then
    delete from apple_tokens where id = p_id;
    return 'deleted';
  end if;
  if now() + least(interval '6 hours', make_interval(mins => (2 ^ least(t.attempts + 1, 10))::int)) >= t.revoke_deadline then
    delete from apple_tokens where id = p_id;                                    -- retention: nothing kept past 72 h
    return 'expired';
  end if;
  update apple_tokens set attempts = t.attempts + 1, last_error = coalesce(p_error, 'apple_unavailable'), lease_until = null,
    next_attempt_at = now() + least(interval '6 hours', make_interval(mins => (2 ^ least(t.attempts + 1, 10))::int))
  where id = p_id;
  return 'retry';
end $$;

-- Retention sweep: any due token past its deadline is deleted (the run that finds them alerts once).
create or replace function apple_token_expire() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  delete from apple_tokens where revoke_deadline is not null and revoke_deadline <= now() and (lease_until is null or lease_until < now());
  get diagnostics n = row_count;
  return n;
end $$;

-- An Apple identity removed from an account: its token is forgotten (not revoked: the person unlinked it themselves).
create or replace function apple_token_forget(p_profile uuid, p_sub text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  delete from apple_tokens where profile_id = p_profile and apple_sub = p_sub and revoke_after is null;
  return found;
end $$;

-- Whether the account still has a token whose revocation is not confirmed (the closing pages say "Stop Using" then).
create or replace function apple_token_pending(p_profile uuid) returns int
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  return (select count(*)::int from apple_tokens where profile_id = p_profile);
end $$;

revoke all on function apple_token_store(uuid, text, bytea, bytea, text), apple_token_begin_revocation(uuid),
  apple_token_claim(uuid, int), apple_token_result(uuid, text, text), apple_token_expire(), apple_token_forget(uuid, text),
  apple_token_pending(uuid) from public, anon, authenticated;
grant execute on function apple_token_store(uuid, text, bytea, bytea, text), apple_token_begin_revocation(uuid),
  apple_token_claim(uuid, int), apple_token_result(uuid, text, text), apple_token_expire(), apple_token_forget(uuid, text),
  apple_token_pending(uuid) to service_role;

-- The data step makes revocation due even if no server run asked (a deletion processed by any path).
create or replace function apple_token_on_closure() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('data_removed', 'done') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    update apple_tokens set revoke_after = now(), revoke_deadline = now() + interval '72 hours', next_attempt_at = now()
    where profile_id = new.subject_id and revoke_after is null;
  end if;
  return null;
end $$;
revoke all on function apple_token_on_closure() from public, anon, authenticated, service_role;
drop trigger if exists apple_token_on_closure on account_deletions;
create trigger apple_token_on_closure after insert or update of status on account_deletions
  for each row execute function apple_token_on_closure();

do $$
begin
  if exists (select 1 from pg_proc where proname = 'refuse_writes_by_closed_account') then
    execute 'drop trigger if exists closed_account_lockout on apple_tokens';
    execute 'create trigger closed_account_lockout before insert or update or delete on apple_tokens '
         || 'for each statement execute function refuse_writes_by_closed_account()';
  end if;
end $$;
