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
-- Review 10 Dec: the fee club's classification, checked, not assumed (dfx-080-c9.1 writes is_demo = false for both
-- clubs; checked here again): a real (non-demo) club in fee-online mode, and on this staging database a fee booking there is REFUSED as
-- payments_not_configured. Proven by trying one as a fixture player; if the attempt were accepted, the whole load rolls
-- back here. Nothing of the attempt stays (it fails inside its own subtransaction).
do $$ begin
  if not exists (select 1 from clubs where id = 'de0000c2-0000-4000-8000-0000000000c2' and payment_mode = 'fee_online' and not is_demo and active) then
    raise exception 'refusing: the Device Fee Club is not the expected real (non-demo) fee-online club';
  end if;
  if exists (select 1 from clubs where id = 'de0000c1-0000-4000-8000-0000000000c1' and (payment_mode <> 'at_desk' or is_demo)) then
    raise exception 'refusing: the Device Desk Club is not the expected real pay-at-club club';
  end if;
end $$;
-- no payment of any kind at the fixture clubs after a staging load (the staging scenarios book at the desk club only)
do $$ begin
  if exists (select 1 from payments where club_id in ('de0000c1-0000-4000-8000-0000000000c1', 'de0000c2-0000-4000-8000-0000000000c2')) then
    raise exception 'refusing: a payment row exists at a fixture club after loading';
  end if;
end $$;
-- dfx-080-c9.1: no fixture file may change the load session's payment provider (dfx-080-c8.2 set 'whish' for the
-- session on staging too, and inside that session a fee hold at the fee club was accepted). The session must still
-- carry the provider the guard read from the database before any fixture file ran; the probe below then runs in the
-- load session exactly as loaded, with no override.
do $$ begin
  if coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') is distinct from current_setting('courtbook.fx_db_provider') then
    raise exception 'refusing: a fixture file changed the load session''s payment provider (now %, database %)',
      coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated'), current_setting('courtbook.fx_db_provider');
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'de00000a-0000-4000-8000-0000000000da', true);
do $$
declare e text; j jsonb; s timestamptz := (((now() at time zone 'Asia/Beirut')::date + 1) + time '10:00') at time zone 'Asia/Beirut';
begin
  begin
    j := to_jsonb(public.reserve_quoted('de0001c2-0000-4000-8000-0000000000c2', s, s + interval '1 hour', gen_random_uuid(),
                                  public.booking_quote('de0001c2-0000-4000-8000-0000000000c2', s, s + interval '1 hour')));
    e := 'accepted: ' || j::text;
  exception when others then e := sqlerrm;
  end;
  if e is distinct from 'payments_not_configured' then
    raise exception 'refusing: a fee booking at the Device Fee Club was not refused as payments_not_configured (%)', e;
  end if;
  raise notice 'fee club: a fee booking is refused (payments_not_configured): no online payment can start';
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', true);
