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
create temp table fx_restarted (id uuid primary key) on commit drop;
do $$
begin
  if to_regclass('auth.sessions') is not null then
    insert into fx_restarted select distinct s.user_id from auth.sessions s
      join auth.users u on u.id = s.user_id
     where s.user_id in (select id from pg_temp.fx_accounts()) and u.banned_until >= now() + interval '99 years'
    on conflict do nothing;
  end if;
  if to_regclass('auth.refresh_tokens') is not null then
    insert into fx_restarted select distinct u.id from auth.refresh_tokens t
      join auth.users u on u.id::text = t.user_id
     where u.id in (select id from pg_temp.fx_accounts()) and u.banned_until >= now() + interval '99 years'
    on conflict do nothing;
  end if;
end $$;
update auth.users set banned_until = date_trunc('second', now()) + interval '100 years'
 where id in (select id from fx_restarted);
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
select format('restarted: %s already-retired fixture account(s) had a session or refresh token again; their wait starts again now', count(*))
  from fx_restarted having count(*) > 0;
select format('retired: %s fixture account(s); remove possible from %s UTC',
              count(*), to_char(max(banned_until - interval '100 years') + pg_temp.fx_token_wait(), 'YYYY-MM-DD HH24:MI'))
  from auth.users where id in (select id from pg_temp.fx_accounts());
