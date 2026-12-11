-- Staging device fixtures: retire the five accounts before remove (Main, 9 Dec; Paul's review: tokens issued before
-- deletion). One transaction, after guard.sql. A signed-in device holds an access token that stays valid until it
-- expires, even after the account is banned or deleted; a table without a foreign key could take a write from it.
-- So: ban every existing fixture account (no new sign-in, no refresh), delete its sessions and refresh tokens, and
-- record the time; remove is refused until the longest token life (fixture-ids.sql) has passed since then, so no
-- token of a fixture account is still valid when the accounts and their data are deleted. Accounts already retired
-- keep their earlier time (retiring again never shortens the wait). Load lifts the ban again.
-- Review 10 Dec (BLOCKER): an account already retired that has a session or a refresh token AGAIN may hold an access
-- token issued after its retire time. Deleting that session is not enough: its wait starts again from now, BEFORE the
-- session and tokens are deleted, so remove stays refused for the full token life after this retire.
\set ON_ERROR_STOP 1
-- the accounts that were already retired BEFORE this run (their time may have to start again)
create temp table fx_prev on commit drop as
  select id from auth.users where id in (select id from pg_temp.fx_accounts()) and banned_until >= now() + interval '99 years';
update auth.users set banned_until = date_trunc('second', now()) + interval '100 years'
 where id in (select id from pg_temp.fx_accounts())
   and (banned_until is null or banned_until < now() + interval '99 years');
-- Review 10 Dec: what is deleted IS what is detected (DELETE … RETURNING): no session or refresh token can be created
-- between finding it and deleting it (and none can be created at all meanwhile: guard.sql holds the account rows).
create temp table fx_hit (id uuid) on commit drop;
do $$
begin
  if to_regclass('auth.sessions') is not null then
    with d as (delete from auth.sessions where user_id in (select id from pg_temp.fx_accounts()) returning user_id)
    insert into fx_hit select user_id from d;
  end if;
  if to_regclass('auth.refresh_tokens') is not null then
    with d as (delete from auth.refresh_tokens where user_id in (select id::text from pg_temp.fx_accounts()) returning user_id)
    insert into fx_hit select user_id::uuid from d;
  end if;
end $$;
-- an account already retired that had a session or refresh token again: its wait starts again now
create temp table fx_restarted on commit drop as select distinct id from fx_hit where id in (select id from fx_prev);
update auth.users set banned_until = date_trunc('second', now()) + interval '100 years'
 where id in (select id from fx_restarted);
select format('restarted: %s already-retired fixture account(s) had a session or refresh token again; their wait starts again now', count(*))
  from fx_restarted having count(*) > 0;
select format('retired: %s fixture account(s); remove possible from %s UTC',
              count(*), to_char(max(banned_until - interval '100 years') + pg_temp.fx_token_wait(), 'YYYY-MM-DD HH24:MI'))
  from auth.users where id in (select id from pg_temp.fx_accounts());
