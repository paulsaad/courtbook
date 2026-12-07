-- Availability journeys (§1, 7 Dec): their own club, courts, prices and players, so a price change or a booking made
-- here can never move another journey's fixture. LOCAL test database only.
\set ON_ERROR_STOP 1
insert into auth.users (id, phone) values
  ('a7000000-0000-4000-8000-0000000000a7', '+96171000071'),
  ('a8000000-0000-4000-8000-0000000000a8', '+96171000072'),
  ('a9000000-0000-4000-8000-0000000000a9', '+96171000073');
update profiles set name = 'Synthetic Avail ' || right(id::text, 2),
       rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('a7000000-0000-4000-8000-0000000000a7', 'a8000000-0000-4000-8000-0000000000a8', 'a9000000-0000-4000-8000-0000000000a9');
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours)
  values ('c7000000-0000-4000-8000-0000000000c7', 'Synthetic Availability Club', 'synthetic-availability', 'at_desk', 'Asia/Beirut', 6);
insert into courts (id, club_id, name, sport) values
  ('c7100000-0000-4000-8000-0000000000c7', 'c7000000-0000-4000-8000-0000000000c7', 'Avail Court 1', 'padel'),
  ('c7200000-0000-4000-8000-0000000000c7', 'c7000000-0000-4000-8000-0000000000c7', 'Avail Court 2', 'padel'),
  ('c7300000-0000-4000-8000-0000000000c7', 'c7000000-0000-4000-8000-0000000000c7', 'Avail Tennis', 'tennis');
insert into price_rules (club_id, start_time, end_time, price_usd, label) values ('c7000000-0000-4000-8000-0000000000c7', '08:00', '23:00', 25, 'All day');
-- the club's staff for the club-actions journeys (moves, cancellations, walk-ins, cutoff changes)
insert into club_staff (club_id, profile_id) values ('c7000000-0000-4000-8000-0000000000c7', '50000000-0000-4000-8000-000000000005');
