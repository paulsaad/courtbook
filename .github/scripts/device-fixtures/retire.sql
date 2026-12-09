-- Staging device fixtures: retire the five accounts before remove (Main, 9 Dec; Paul's review: tokens issued before
-- deletion). One transaction, after guard.sql. A signed-in device holds an access token that stays valid until it
-- expires, even after the account is banned or deleted; a table without a foreign key could take a write from it.
-- So: ban every existing fixture account (no new sign-in, no refresh), delete its sessions and refresh tokens, and
-- record the time; remove is refused until the longest token life (fixture-ids.sql) has passed since then, so no
-- token of a fixture account is still valid when the accounts and their data are deleted. Accounts already retired
-- keep their earlier time (retiring again never shortens the wait). Load lifts the ban again.
\set ON_ERROR_STOP 1
update auth.users set banned_until = date_trunc('second', now()) + interval '100 years'
 where id in (select id from pg_temp.fx_accounts())
   and (banned_until is null or banned_until < now() + interval '99 years');
do $$ begin
  if to_regclass('auth.sessions') is not null then
    delete from auth.sessions where user_id in (select id from pg_temp.fx_accounts());
  end if;
  if to_regclass('auth.refresh_tokens') is not null then
    delete from auth.refresh_tokens where user_id in (select id::text from pg_temp.fx_accounts());
  end if;
end $$;
select format('retired: %s fixture account(s); remove possible from %s UTC',
              count(*), to_char(max(banned_until - interval '100 years') + pg_temp.fx_token_wait(), 'YYYY-MM-DD HH24:MI'))
  from auth.users where id in (select id from pg_temp.fx_accounts());
