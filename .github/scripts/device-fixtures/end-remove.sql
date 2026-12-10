-- Staging device fixtures: end of the remove transaction (after remove-data.sql). The five accounts are deleted HERE,
-- in the same transaction as their data (8 Dec, Paul's review): there is no interval between "data removed" and
-- "accounts deleted" in which a new relationship to a fixture account could appear. Every public table has been locked
-- against writers since begin.sql, so a real write that would reference a fixture account waits for this commit and
-- then fails its foreign key (the account is gone); a real write that does not, simply waits and then succeeds.
-- Deleting the auth.users row is how the staging suites already remove their throwaway accounts (staging_smoke.sh,
-- staging_cancel.sh, staging_api.mjs); Supabase Auth's own rows (identities, sessions, factors) cascade.
\set ON_ERROR_STOP 1
select pg_temp.fx_build();
do $$ begin
  if exists (select 1 from fx_row where tbl not in ('auth.users'::regclass, 'public.profiles'::regclass)) then
    raise exception 'refusing: fixture rows remain outside the accounts';
  end if;
  perform pg_temp.fx_mapping_check('before deleting the accounts');
  -- files are not rows: a fixture account must own none (photo uploads are paused; checked, not assumed)
  if to_regclass('storage.objects') is not null and exists (
       select 1 from storage.objects o where coalesce(to_jsonb(o) ->> 'owner_id', to_jsonb(o) ->> 'owner', '') like 'de00000_-0000-4000-8000-0000000000d_') then
    raise exception 'refusing: a fixture account owns stored files';
  end if;
end $$;
delete from auth.users where id in (select id from pg_temp.fx_accounts())
  and id::text in (select key from fx_row where tbl = 'auth.users'::regclass);
-- nothing of the fixtures is left, and every real row is exactly as before
select pg_temp.fx_build();
do $$ begin
  if exists (select 1 from fx_row) or exists (select 1 from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_') then
    raise exception 'refusing: fixture rows remain after the accounts were deleted';
  end if;
  -- review 10 Dec: no session or refresh token of a fixture account may outlive it. Sessions cascade and cannot be
  -- created meanwhile (guard.sql holds the account rows); a refresh token row has no key to the account, so it is
  -- checked here, last, and the whole remove rolls back if one appeared (fail closed).
  if (to_regclass('auth.sessions') is not null and exists (select 1 from auth.sessions where user_id::text like 'de00000_-0000-4000-8000-0000000000d_'))
     or (to_regclass('auth.refresh_tokens') is not null and exists (select 1 from auth.refresh_tokens where user_id like 'de00000_-0000-4000-8000-0000000000d_')) then
    raise exception 'refusing: a fixture session or refresh token exists at the end of remove; nothing was removed';
  end if;
end $$;
select pg_temp.fx_snap('after');
select pg_temp.fx_same('before', 'after');
