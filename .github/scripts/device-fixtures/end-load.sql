-- Staging device fixtures: end of the load transaction (after Aux's files and his verify.sql). Any failure rolls back
-- the whole load: nothing of it stays.
\set ON_ERROR_STOP 1
select pg_temp.fx_build();
select pg_temp.fx_refuse_cross('after loading');
select pg_temp.fx_snap('after');
select pg_temp.fx_same('before', 'after');
do $$ begin
  perform pg_temp.fx_mapping_check('after loading');
  -- the five sign-ins are the staging email/password accounts made by accounts.mjs, never rows the SQL inserted
  if (select count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_'
        and email like 'device.%@courtbook.test' and email_confirmed_at is not null and coalesce(phone, '') = '') <> 5
     or (select count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_') <> 5 then
    raise exception 'refusing: the fixture accounts are not exactly the five staging email accounts';
  end if;
  if exists (select 1 from auth.users where id in (select id from pg_temp.fx_accounts()) and banned_until > now()) then
    raise exception 'refusing: a fixture account is still banned (retired) after loading';
  end if;
  if exists (select 1 from profiles where id::text like 'de00000_-0000-4000-8000-0000000000d_' and 'admin' = any (roles)) then
    raise exception 'refusing: a fixture account has the admin role on staging';
  end if;
end $$;
