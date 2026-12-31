-- Games fixtures for the matchmaking and messaging journeys (LOCAL test database only; recreated every run).
\set ON_ERROR_STOP 1
insert into auth.users (id, phone) values ('cc000000-0000-4000-8000-0000000000cc', '+96171000004'), ('dd000000-0000-4000-8000-0000000000dd', '+96171000005');
update profiles set name = 'Synthetic Cy', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = 'cc000000-0000-4000-8000-0000000000cc';
update profiles set name = 'Synthetic Dee', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = 'dd000000-0000-4000-8000-0000000000dd';
-- A's bookings for games: a3 (open game), a4 (game whose court the club cancels), a5 (replacement)
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) values
  ('a3000000-0000-4000-8000-0000000000a3', 'c0000000-0000-4000-8000-00000000000c', 'c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 5 + time '10:00') at time zone 'Asia/Beirut', (current_date + 5 + time '11:30') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0),
  ('a4000000-0000-4000-8000-0000000000a4', 'c0000000-0000-4000-8000-00000000000c', 'c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 6 + time '10:00') at time zone 'Asia/Beirut', (current_date + 6 + time '11:30') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0),
  ('a5000000-0000-4000-8000-0000000000a5', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 6 + time '12:00') at time zone 'Asia/Beirut', (current_date + 6 + time '13:30') at time zone 'Asia/Beirut', 'confirmed', 'app', 30, 0);
-- GO: open game, 2 places, on a3. GA: approval game, 1 place, no court. GL: open game on a4 (court cancelled in the journey).
insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, booking_id, join_mode, note) values
  ('90000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-00000000000c', 'padel', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 5 + time '10:00') at time zone 'Asia/Beirut', (current_date + 5 + time '11:30') at time zone 'Asia/Beirut', 2, 'a3000000-0000-4000-8000-0000000000a3', 'open', 'Open synthetic game'),
  ('90000000-0000-4000-8000-0000000000f2', 'c0000000-0000-4000-8000-00000000000c', 'padel', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 7 + time '18:00') at time zone 'Asia/Beirut', (current_date + 7 + time '19:30') at time zone 'Asia/Beirut', 1, null, 'approval', 'Approval synthetic game'),
  ('90000000-0000-4000-8000-0000000000f3', 'c0000000-0000-4000-8000-00000000000c', 'padel', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 6 + time '10:00') at time zone 'Asia/Beirut', (current_date + 6 + time '11:30') at time zone 'Asia/Beirut', 3, 'a4000000-0000-4000-8000-0000000000a4', 'open', 'Court-lost synthetic game');
-- GC: the chat game (A organiser; B and C accepted; D outside). GC2: a second conversation (A organiser, B accepted).
insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, join_mode, note) values
  ('90000000-0000-4000-8000-0000000000c1', 'c0000000-0000-4000-8000-00000000000c', 'padel', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 8 + time '18:00') at time zone 'Asia/Beirut', (current_date + 8 + time '19:30') at time zone 'Asia/Beirut', 3, 'open', 'Chat synthetic game'),
  ('90000000-0000-4000-8000-0000000000c2', 'c0000000-0000-4000-8000-00000000000c', 'tennis', 'a0000000-0000-4000-8000-00000000000a',
   (current_date + 9 + time '18:00') at time zone 'Asia/Beirut', (current_date + 9 + time '19:30') at time zone 'Asia/Beirut', 1, 'open', 'Second chat game');
insert into match_players (match_id, profile_id, status) values
  ('90000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-00000000000b', 'accepted'),
  ('90000000-0000-4000-8000-0000000000c1', 'cc000000-0000-4000-8000-0000000000cc', 'accepted'),
  ('90000000-0000-4000-8000-0000000000c2', 'b0000000-0000-4000-8000-00000000000b', 'accepted');
-- one court per ACTIVE sport of the catalogue at the synthetic club (padel already has two; table tennis is inactive in
-- the seed catalogue, so the database refuses a court for it), for posting games of every sport
insert into courts (club_id, name, sport)
select 'c0000000-0000-4000-8000-00000000000c', initcap(replace(s, '_', ' ')) || ' court', s::sport
  from unnest(array['tennis','squash','badminton','basketball','football','volleyball','other']) s;
-- booking-lifecycle players (each player's own limit of upcoming bookings is respected, never relaxed) and an
-- all-day club so a booking a few hours ahead fits its hours whatever time the suite runs
insert into auth.users (id, phone) values
  ('e1000000-0000-4000-8000-0000000000e1', '+96171000011'), ('e2000000-0000-4000-8000-0000000000e2', '+96171000012'),
  ('e3000000-0000-4000-8000-0000000000e3', '+96171000013'), ('e4000000-0000-4000-8000-0000000000e4', '+96171000014'),
  ('e5000000-0000-4000-8000-0000000000e5', '+96171000015'), ('e6000000-0000-4000-8000-0000000000e6', '+96171000016');
update profiles set name = 'Synthetic E' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'e_000000-0000-4000-8000-0000000000e_';
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, open_time, close_time)
  values ('c9000000-0000-4000-8000-0000000000c9', 'Synthetic All-Day Club', 'synthetic-allday', 'at_desk', 'Asia/Beirut', 6, '00:00', '23:59');
insert into courts (id, club_id, name, sport) values ('c9100000-0000-4000-8000-0000000000c9', 'c9000000-0000-4000-8000-0000000000c9', 'All-Day Court', 'padel');
insert into price_rules (club_id, start_time, end_time, price_usd, label) values ('c9000000-0000-4000-8000-0000000000c9', '00:00', '23:59', 30, 'All day');
