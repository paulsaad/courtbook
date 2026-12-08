-- Staging device fixtures: environment verification, run INSIDE the load or remove transaction, before anything is
-- written. Any failed condition raises, and the transaction writes nothing. (Main, 8 Dec; separate from the 0.8.0 pair.)
-- Session settings expected (set by device-fixtures.sh in the same transaction):
--   courtbook.fixture_target     = 'staging-reviewed'
--   courtbook.fixture_authorized = the operation's exact phrase
--   courtbook.fixture_op         = 'load' | 'remove'
\set ON_ERROR_STOP 1
do $$
declare op text := current_setting('courtbook.fixture_op', true); n int;
  want text := case current_setting('courtbook.fixture_op', true) when 'load' then 'load device fixtures on staging' when 'remove' then 'remove device fixtures on staging' end;
begin
  if current_setting('courtbook.fixture_target', true) is distinct from 'staging-reviewed' then
    raise exception 'refusing: no staging fixture mark in this session';
  end if;
  if op is null or op not in ('load', 'remove') then raise exception 'refusing: unknown fixture operation %', op; end if;
  if want is null or current_setting('courtbook.fixture_authorized', true) is distinct from want then
    raise exception 'refusing: the authorization phrase in this session is not the % phrase', op;
  end if;
  -- the staging database, and only it
  if to_regclass('staging_meta.applied') is null then raise exception 'refusing: not the staging database (no staging marker)'; end if;
  if current_database() = 'courtbook_api' then raise exception 'refusing: the local disposable database is not staging'; end if;
  -- remove deletes the accounts in the same transaction as their data; never create accounts that cannot be removed so
  if not has_table_privilege('auth.users', 'DELETE') then
    raise exception 'refusing: this database role cannot delete from auth.users (remove deletes the accounts with their data, in one transaction)';
  end if;
  if op = 'load' then
    -- the release state the fixtures are written for: 0135 applied, push off, the legacy doors closed (S1)
    if not exists (select 1 from staging_meta.applied where name like '0135\_%') then
      raise exception 'refusing: 0135 is not applied on staging (the fixtures need the 0.8.0 schema)';
    end if;
    if coalesce((select value from app_settings where key = 'push_delivery'), 'missing') <> 'off' then
      raise exception 'refusing: push delivery is not off';
    end if;
    if coalesce((select value from app_settings where key = 'legacy_booking'), 'missing') <> 'refused' then
      raise exception 'refusing: the legacy booking doors are open (run S1 first: the fixtures create a fee club, which 0133 refuses while the doors are open)';
    end if;
    -- isolation: the synthetic phones must not belong to anyone outside the fixture namespace
    select count(*) into n from auth.users
     where phone in ('+96171990001', '+96171990002', '+96171990003', '+96171990009', '+96171990010', '96171990001', '96171990002', '96171990003', '96171990009', '96171990010')
       and id::text not like 'de00000_-0000-4000-8000-0000000000d_';
    if n > 0 then raise exception 'refusing: % real account(s) already use a fixture phone number', n; end if;
    select count(*) into n from auth.users
     where lower(email) in ('device.alpha@courtbook.test', 'device.bravo@courtbook.test', 'device.charlie@courtbook.test', 'device.staff@courtbook.test', 'device.admin@courtbook.test')
       and id::text not like 'de00000_-0000-4000-8000-0000000000d_';
    if n > 0 then raise exception 'refusing: % real account(s) already use a fixture email address', n; end if;
    if exists (select 1 from clubs where slug in ('device-desk', 'device-fee') and id::text not like 'de0000c_-%') then
      raise exception 'refusing: a club outside the fixture namespace uses a fixture slug';
    end if;
  end if;
end $$;
