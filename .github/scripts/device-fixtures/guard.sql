-- Staging device fixtures: environment verification, run INSIDE the load or remove transaction, before anything is
-- written. Any failed condition raises, and the transaction writes nothing. (Main, 8 Dec; separate from the 0.8.0 pair.)
-- Session settings expected (set by device-fixtures.sh in the same transaction):
--   courtbook.fixture_target     = 'staging-reviewed'
--   courtbook.fixture_authorized = the operation's exact phrase
--   courtbook.fixture_op         = 'load' | 'retire' | 'remove'
-- fixture-ids.sql is loaded first.
\set ON_ERROR_STOP 1
do $$
declare op text := current_setting('courtbook.fixture_op', true); n int;
  want text := case current_setting('courtbook.fixture_op', true) when 'load' then 'load device fixtures on staging'
                 when 'retire' then 'retire device fixture accounts on staging' when 'remove' then 'remove device fixtures on staging' end;
  wait_left interval;
begin
  if current_setting('courtbook.fixture_target', true) is distinct from 'staging-reviewed' then
    raise exception 'refusing: no staging fixture mark in this session';
  end if;
  if op is null or op not in ('load', 'retire', 'remove') then raise exception 'refusing: unknown fixture operation %', op; end if;
  if want is null or current_setting('courtbook.fixture_authorized', true) is distinct from want then
    raise exception 'refusing: the authorization phrase in this session is not the % phrase', op;
  end if;
  -- Review 10 Dec (concurrency): retire and remove hold every fixture account row FOR UPDATE from here to commit. Supabase
  -- Auth creates a session by inserting into auth.sessions, whose foreign key to auth.users takes a KEY SHARE lock on
  -- the account row; refresh tokens reference a session. So a sign-in or refresh for a fixture account that starts
  -- while retire or remove runs WAITS for it: after retire it lands after the retire time (remove then refuses until
  -- retire is run again, which restarts the wait); after remove the account is gone and its insert fails.
  if op in ('retire', 'remove') then
    perform 1 from auth.users where id in (select id from pg_temp.fx_accounts()) order by id for update;
  end if;
  -- the staging database, and only it
  if to_regclass('staging_meta.applied') is null then raise exception 'refusing: not the staging database (no staging marker)'; end if;
  if current_database() = 'courtbook_api' then raise exception 'refusing: the local disposable database is not staging'; end if;
  -- remove deletes the accounts in the same transaction as their data; never create accounts that cannot be removed so
  if not has_table_privilege('auth.users', 'DELETE') then
    raise exception 'refusing: this database role cannot delete from auth.users (remove deletes the accounts with their data, in one transaction)';
  end if;
  -- each fixture id with exactly its assigned email
  perform pg_temp.fx_mapping_check('guard');
  if op = 'remove' then
    -- tokens issued before 'retire' must have expired: every fixture account that exists was retired (banned, its
    -- sessions and refresh tokens deleted) at least the longest token life ago. Retire stores its time as
    -- banned_until = retire time + 100 years.
    if exists (select 1 from auth.users u where u.id in (select id from pg_temp.fx_accounts())
                 and (u.banned_until is null or u.banned_until < now() + interval '99 years')) then
      raise exception 'refusing: retire the fixture accounts first (device_fixtures_retire), then wait % before remove', pg_temp.fx_token_wait();
    end if;
    select max(u.banned_until - interval '100 years') + pg_temp.fx_token_wait() - now() into wait_left
      from auth.users u where u.id in (select id from pg_temp.fx_accounts());
    if wait_left > interval '0' then
      raise exception 'refusing: tokens issued before retire may still be valid; remove is possible in % minutes', ceil(extract(epoch from wait_left) / 60);
    end if;
    if to_regclass('auth.sessions') is not null and exists (select 1 from auth.sessions where user_id in (select id from pg_temp.fx_accounts())) then
      raise exception 'refusing: a fixture account has a session again; retire it again (the wait then starts again)';
    end if;
    if to_regclass('auth.refresh_tokens') is not null and exists (select 1 from auth.refresh_tokens where user_id in (select id::text from pg_temp.fx_accounts())) then
      raise exception 'refusing: a fixture account has a refresh token again; retire it again (the wait then starts again)';
    end if;
  end if;
  if op = 'load' then
    -- the release state the fixtures are written for: 0135 applied, push off, the legacy doors closed (S1)
    if not exists (select 1 from staging_meta.applied where name like '0135\_%') then
      raise exception 'refusing: 0135 is not applied on staging (the fixtures need the 0.8.0 schema)';
    end if;
    -- review 10 Dec: the Device Fee Club is NOT a demo club (fee online, as a real club). Online fees on a real club
    -- are refused by the database while the provider is 'simulated' (payments_not_configured, 0105/0132/0133), and the
    -- only other provider in the code (whish) refuses every start. If staging were ever given another provider, the
    -- fee club could take real fees: then the fixtures are not loaded at all.
    if coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') <> 'simulated' then
      raise exception 'refusing: staging has a payment provider other than simulated (%): the Device Fee Club could take real fees', current_setting('app.payment_provider', true);
    end if;
    -- what every OTHER session on staging sees (Aux's 00-common.sql later names a provider for the load session only);
    -- end-load.sql proves the fee club against this value
    perform set_config('courtbook.fx_db_provider', coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated'), true);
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
