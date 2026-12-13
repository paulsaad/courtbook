-- lost-response recovery qualification (lost-response.journey.tsx, WS5 13 Dec): its own club, courts and players only.
-- Pay at the club (at_desk), open all day, $30 all day; nothing else uses these ids.
insert into auth.users (id, phone)
select ('d8' || lpad(to_hex(n), 2, '0') || '0000-0000-4000-8000-0000000000d8')::uuid, '+961719' || lpad(n::text, 5, '0') from generate_series(1, 16) n
on conflict do nothing;
update profiles set name = 'Synthetic L' || substr(id::text, 3, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'd8__0000-0000-4000-8000-0000000000d8';
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, open_time, close_time)
  values ('c8000000-0000-4000-8000-0000000000c8', 'Synthetic Recovery Club', 'synthetic-recovery', 'at_desk', 'Asia/Beirut', 6, '00:00', '23:59')
  on conflict do nothing;
insert into courts (id, club_id, name, sport) values
  ('c8100000-0000-4000-8000-0000000000c8', 'c8000000-0000-4000-8000-0000000000c8', 'Recovery Court A', 'padel'),
  ('c8200000-0000-4000-8000-0000000000c8', 'c8000000-0000-4000-8000-0000000000c8', 'Recovery Court B', 'padel')
  on conflict do nothing;
insert into price_rules (club_id, start_time, end_time, price_usd, label)
  select 'c8000000-0000-4000-8000-0000000000c8', '00:00', '23:59', 30, 'All day'
  where not exists (select 1 from price_rules where club_id = 'c8000000-0000-4000-8000-0000000000c8');
-- fault gate (fault-gate.journey.tsx, 13 Dec): a FIXTURE club, marked by server work exactly as the reviewed fixture
-- workflow marks dfx-090 clubs (no signed-in caller can set fixture_generation: 0153's guard), and its court.
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, open_time, close_time, fixture_generation)
  values ('c8600000-0000-4000-8000-0000000000c8', 'Fixture Gate Club', 'fx-gate-g1', 'at_desk', 'Asia/Beirut', 6, '00:00', '23:59', 'dfx-090-club.1-g9')
  on conflict do nothing;
insert into courts (id, club_id, name, sport) values
  ('c8700000-0000-4000-8000-0000000000c8', 'c8600000-0000-4000-8000-0000000000c8', 'Fixture Court', 'padel')
  on conflict do nothing;
insert into price_rules (club_id, start_time, end_time, price_usd, label)
  select 'c8600000-0000-4000-8000-0000000000c8', '00:00', '23:59', 30, 'All day'
  where not exists (select 1 from price_rules where club_id = 'c8600000-0000-4000-8000-0000000000c8');
-- fault gate: four dfx-090-shaped fixture accounts (ids df09…; LOCAL journey database only)
insert into auth.users (id, phone)
select ('df090900-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, '+961719900' || lpad(n::text, 2, '0') from generate_series(1, 4) n
on conflict do nothing;
update profiles set name = 'Synthetic F' || right(id::text, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'df090900-0000-4000-8000-0000000000__';
