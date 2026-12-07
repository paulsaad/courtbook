-- Device acceptance starting states: COMMON part (accounts and clubs every scenario uses).
-- SYNTHETIC ONLY: fixed ids in the "de" namespace, names starting "Device", phones in +9617199xxxx. No real person.
-- Refuses to run unless the loader marked the target as the disposable local database (load.sh). Not for staging:
-- applying any of this to staging is a separate step that needs Paul's explicit authorization (README.md).
\set ON_ERROR_STOP 1
do $$ begin
  if current_setting('courtbook.fixture_target', true) is distinct from 'local-disposable' or current_database() <> 'courtbook_api' then
    raise exception 'refusing: device states load only into the disposable local database (courtbook_api via load.sh)';
  end if;
end $$;
-- DA = device A (Galaxy A17), DB = device B (iPhone 11), DC = a third account for switching, DS = club staff, DE = admin
insert into auth.users (id, phone) values
  ('de00000a-0000-4000-8000-0000000000da', '+96171990001'),
  ('de00000b-0000-4000-8000-0000000000db', '+96171990002'),
  ('de00000c-0000-4000-8000-0000000000dc', '+96171990003'),
  ('de00000d-0000-4000-8000-0000000000dd', '+96171990009'),
  ('de00000e-0000-4000-8000-0000000000de', '+96171990010')
on conflict (id) do nothing;
update profiles set name = case id
    when 'de00000a-0000-4000-8000-0000000000da' then 'Device Alpha' when 'de00000b-0000-4000-8000-0000000000db' then 'Device Bravo'
    when 'de00000c-0000-4000-8000-0000000000dc' then 'Device Charlie' when 'de00000e-0000-4000-8000-0000000000de' then 'Device Admin' else 'Device Staff' end,
  rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', level = 'intermediate', sports = '{padel,tennis}'
 where id::text like 'de00000_-0000-4000-8000-0000000000d_';
update profiles set roles = '{player,admin}' where id = 'de00000e-0000-4000-8000-0000000000de';   -- records the completed refund (refund.sql)
-- a pay-at-club club and a fee-online club, open all day so a state "in two hours" fits whenever it is loaded
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, open_time, close_time, service_fee_usd, hold_minutes, max_upcoming_bookings) values
  ('de0000c1-0000-4000-8000-0000000000c1', 'Device Desk Club', 'device-desk', 'at_desk', 'Asia/Beirut', 6, '00:00', '23:59', 0, 10, 20),
  ('de0000c2-0000-4000-8000-0000000000c2', 'Device Fee Club', 'device-fee', 'fee_online', 'Asia/Beirut', 6, '00:00', '23:59', 2.00, 10, 20)
on conflict (id) do nothing;
insert into courts (id, club_id, name, sport) values
  ('de0001c1-0000-4000-8000-0000000000c1', 'de0000c1-0000-4000-8000-0000000000c1', 'Device Court 1', 'padel'),
  ('de0002c1-0000-4000-8000-0000000000c1', 'de0000c1-0000-4000-8000-0000000000c1', 'Device Court 2', 'padel'),
  ('de0003c1-0000-4000-8000-0000000000c1', 'de0000c1-0000-4000-8000-0000000000c1', 'Device Tennis', 'tennis'),
  ('de0001c2-0000-4000-8000-0000000000c2', 'de0000c2-0000-4000-8000-0000000000c2', 'Device Fee Court 1', 'padel'),
  ('de0002c2-0000-4000-8000-0000000000c2', 'de0000c2-0000-4000-8000-0000000000c2', 'Device Fee Court 2', 'padel')
on conflict (id) do nothing;
insert into price_rules (club_id, start_time, end_time, price_usd, label)
select c, '00:00', '23:59', 30, 'All day' from unnest(array['de0000c1-0000-4000-8000-0000000000c1', 'de0000c2-0000-4000-8000-0000000000c2']::uuid[]) c
 where not exists (select 1 from price_rules p where p.club_id = c);
insert into club_staff (club_id, profile_id) values
  ('de0000c1-0000-4000-8000-0000000000c1', 'de00000d-0000-4000-8000-0000000000dd'),
  ('de0000c2-0000-4000-8000-0000000000c2', 'de00000d-0000-4000-8000-0000000000dd')
on conflict do nothing;
-- t(day, 'HH:MM'): a time in Beirut, `day` days from today
create or replace function pg_temp.t(d int, hm text) returns timestamptz language sql as
  $$ select ((current_date + d) + hm::time) at time zone 'Asia/Beirut' $$;
-- h(n): the whole hour n hours from now (a state "in two hours" whenever it is loaded), as the START of a 1-hour slot:
-- a slot may not cross midnight in Beirut (the clubs close 23:59), so a 23:00 start moves to 00:00 (still inside the
-- 6 h cutoff). Callers end the slot at h(n) + 1 hour, never at h(n + 1). (Failed when loaded at 20:xx Beirut, 7 Dec.)
create or replace function pg_temp.h(n int) returns timestamptz language sql as $$
  select b + case when extract(hour from b at time zone 'Asia/Beirut') = 23 then interval '1 hour' else interval '0' end
    from (select date_trunc('hour', now()) + make_interval(hours => n) b) x $$;
-- psql macros: act as one synthetic account (as the app or the website would), then back to the loader
\set as_da 'select set_config(''request.jwt.claims'', ''{"sub":"de00000a-0000-4000-8000-0000000000da","role":"authenticated"}'', false); set role authenticated;'
\set as_db 'select set_config(''request.jwt.claims'', ''{"sub":"de00000b-0000-4000-8000-0000000000db","role":"authenticated"}'', false); set role authenticated;'
\set as_dc 'select set_config(''request.jwt.claims'', ''{"sub":"de00000c-0000-4000-8000-0000000000dc","role":"authenticated"}'', false); set role authenticated;'
\set as_ds 'select set_config(''request.jwt.claims'', ''{"sub":"de00000d-0000-4000-8000-0000000000dd","role":"authenticated"}'', false); set role authenticated;'
\set as_de 'select set_config(''request.jwt.claims'', ''{"sub":"de00000e-0000-4000-8000-0000000000de","role":"authenticated"}'', false); set role authenticated;'
\set as_service 'select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set back 'reset role; select set_config(''request.jwt.claims'', '''', false);'
-- the provider name Main's gateway answers to (only a name: nothing provider-specific is modelled); local session only
select set_config('app.payment_provider', 'whish', false);
-- this database revokes EXECUTE from PUBLIC by default: the two session-only time helpers are granted for this session
grant execute on function pg_temp.t(int, text), pg_temp.h(int) to authenticated, service_role;
