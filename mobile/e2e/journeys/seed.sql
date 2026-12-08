-- Synthetic journey fixtures (LOCAL test database only; build.sh recreates it on every run, which is the teardown).
-- Fixed IDs so journeys and failure reports are reproducible; times relative to today in the club's zone.
\set ON_ERROR_STOP 1
insert into auth.users (id, phone) values
  ('a0000000-0000-4000-8000-00000000000a', '+96171000001'),
  ('b0000000-0000-4000-8000-00000000000b', '+96171000002'),
  ('50000000-0000-4000-8000-000000000005', '+96171000003');
update profiles set name = 'Synthetic Alex', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = 'a0000000-0000-4000-8000-00000000000a';
update profiles set name = 'Synthetic Bea', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = 'b0000000-0000-4000-8000-00000000000b';
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours)
  values ('c0000000-0000-4000-8000-00000000000c', 'Synthetic Pay-at-Club', 'synthetic-desk', 'at_desk', 'Asia/Beirut', 6);
insert into courts (id, club_id, name, sport) values
  ('c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c', 'Court One', 'padel'),
  ('c2000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-00000000000c', 'Court Two', 'padel');
insert into price_rules (club_id, start_time, end_time, price_usd, label) values ('c0000000-0000-4000-8000-00000000000c', '08:00', '23:00', 30, 'All day');
insert into club_staff (club_id, profile_id) values ('c0000000-0000-4000-8000-00000000000c', '50000000-0000-4000-8000-000000000005');
-- A: two confirmed pay-at-club bookings (a1 for the booking journeys, a2 for the games journey: journeys never share
-- a fixture they change); B: one of B's own
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) values
  ('a1000000-0000-4000-8000-0000000000a1', 'c0000000-0000-4000-8000-00000000000c', 'c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 2 + time '10:00') at time zone 'Asia/Beirut', (current_date + 2 + time '11:30') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0),
  ('a2000000-0000-4000-8000-0000000000a2', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 4 + time '17:00') at time zone 'Asia/Beirut', (current_date + 4 + time '18:30') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0),
  ('b1000000-0000-4000-8000-0000000000b1', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b',
   (current_date + 3 + time '18:00') at time zone 'Asia/Beirut', (current_date + 3 + time '19:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0);
