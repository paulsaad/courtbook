-- Visual lab content (LOCAL scratch database only; synthetic names, numbers and places in North Lebanon).
\set ON_ERROR_STOP 1
-- people
insert into auth.users (id, phone) values
  ('11111111-1111-4111-8111-111111111111', '+96170990001'), -- Nour (the signed-in player)
  ('22222222-2222-4222-8222-222222222222', '+96170990002'), -- Karim
  ('33333333-3333-4333-8333-333333333333', '+96170990003'), -- Maya
  ('44444444-4444-4444-8444-444444444444', '+96170990004'), -- Rami
  ('55555555-5555-4555-8555-555555555555', '+96170990005'), -- Lea
  ('66666666-6666-4666-8666-666666666666', '+96170990006'), -- coach Georges
  ('77777777-7777-4777-8777-777777777777', '+96170990007') on conflict do nothing; -- coach Rita
update profiles p set name = v.n, level = v.l::player_level, sports = v.s::sport[], rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
  from (values ('11111111-1111-4111-8111-111111111111'::uuid, 'Nour Haddad', 'intermediate', '{padel,tennis}'),
               ('22222222-2222-4222-8222-222222222222'::uuid, 'Karim Saad', 'advanced', '{padel}'),
               ('33333333-3333-4333-8333-333333333333'::uuid, 'Maya Khoury', 'intermediate', '{padel,squash}'),
               ('44444444-4444-4444-8444-444444444444'::uuid, 'Rami Fares', 'intermediate', '{tennis,padel}'),
               ('55555555-5555-4555-8555-555555555555'::uuid, 'Lea Nassar', 'beginner', '{padel}'),
               ('66666666-6666-4666-8666-666666666666'::uuid, 'Georges Abi Nader', 'advanced', '{padel,tennis}'),
               ('77777777-7777-4777-8777-777777777777'::uuid, 'Rita Mansour', 'advanced', '{squash,badminton}')) v(i, n, l, s)
 where p.id = v.i;

-- clubs (the seed's Batroun demo club becomes a published club; three more)
update clubs set is_demo = false, payment_mode = 'at_desk', town_id = (select id from towns where name_en = 'Batroun'), cover_url = '/storage/v1/object/public/club-media/batroun/cover.jpg',
  description = 'Three padel courts and two clay tennis courts five minutes from the old souk. Floodlit every evening.',
  address = 'Main road, near the old souk', has_parking = true, has_changing_rooms = true, has_cafe = true, has_floodlights = true,
  open_time = '08:00', close_time = '23:00' where slug = 'batroun';
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, open_time, close_time, town_id, cover_url, description, has_parking, has_floodlights)
values
 ('c1a00000-0000-4000-8000-000000000001', 'Tripoli Sports Center', 'tripoli-sports', 'at_desk', 'Asia/Beirut', 6, '07:00', '23:00',
  (select id from towns where name_en = 'Tripoli'), '/storage/v1/object/public/club-media/tripoli/cover.jpg', 'Indoor halls for football, basketball and volleyball, with two glass-back squash courts.', true, true),
 ('c1a00000-0000-4000-8000-000000000002', 'Chekka Racquet Club', 'chekka-racquet', 'at_desk', 'Asia/Beirut', 12, '08:00', '22:00',
  (select id from towns where name_en = 'Chekka'), null, 'Padel by the sea, a squash court and two badminton courts.', true, false),
 ('c1a00000-0000-4000-8000-000000000003', 'Amioun Tennis Courts', 'amioun-tennis', 'at_desk', 'Asia/Beirut', 6, '08:00', '21:00',
  (select id from towns where name_en = 'Amioun'), '/storage/v1/object/public/club-media/amioun/cover.jpg', 'Two hard courts among the olive groves.', false, true);
insert into courts (club_id, name, sport, surface, sort) values
 ('c1a00000-0000-4000-8000-000000000001', 'Pitch A', 'football', 'turf', 1), ('c1a00000-0000-4000-8000-000000000001', 'Hall 1', 'basketball', 'parquet', 2),
 ('c1a00000-0000-4000-8000-000000000001', 'Hall 2', 'volleyball', 'parquet', 3), ('c1a00000-0000-4000-8000-000000000001', 'Squash 1', 'squash', null, 4),
 ('c1a00000-0000-4000-8000-000000000001', 'Squash 2', 'squash', null, 5),
 ('c1a00000-0000-4000-8000-000000000002', 'Padel Sea', 'padel', 'artificial grass', 1), ('c1a00000-0000-4000-8000-000000000002', 'Padel Garden', 'padel', 'artificial grass', 2),
 ('c1a00000-0000-4000-8000-000000000002', 'Squash', 'squash', null, 3), ('c1a00000-0000-4000-8000-000000000002', 'Badminton 1', 'badminton', null, 4),
 ('c1a00000-0000-4000-8000-000000000003', 'Court 1', 'tennis', 'hard', 1), ('c1a00000-0000-4000-8000-000000000003', 'Court 2', 'tennis', 'hard', 2);
insert into price_rules (club_id, start_time, end_time, price_usd, label) values
 ('c1a00000-0000-4000-8000-000000000001', '07:00', '17:00', 40, 'Day'), ('c1a00000-0000-4000-8000-000000000001', '17:00', '23:00', 60, 'Evening'),
 ('c1a00000-0000-4000-8000-000000000002', '08:00', '22:00', 28, 'All day'),
 ('c1a00000-0000-4000-8000-000000000003', '08:00', '21:00', 20, 'All day');
insert into club_media (club_id, kind, path) values
 ((select id from clubs where slug = 'batroun'), 'logo', 'batroun/logo.png'), ('c1a00000-0000-4000-8000-000000000001', 'logo', 'tripoli/logo.png'),
 ('c1a00000-0000-4000-8000-000000000003', 'logo', 'amioun/logo.png');

-- Nour's bookings: tomorrow evening padel at Batroun, in three days tennis at Amioun, one past, one cancelled
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) values
 ('b0000001-0000-4000-8000-000000000001', (select id from clubs where slug='batroun'), (select id from courts where name='Padel 2'), '11111111-1111-4111-8111-111111111111',
  (current_date + 1 + time '19:00') at time zone 'Asia/Beirut', (current_date + 1 + time '20:30') at time zone 'Asia/Beirut', 'confirmed', 'app', 45, 1),
 ('b0000001-0000-4000-8000-000000000002', 'c1a00000-0000-4000-8000-000000000003', (select id from courts where club_id='c1a00000-0000-4000-8000-000000000003' and name='Court 1'), '11111111-1111-4111-8111-111111111111',
  (current_date + 3 + time '09:00') at time zone 'Asia/Beirut', (current_date + 3 + time '10:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 20, 1),
 ('b0000001-0000-4000-8000-000000000003', (select id from clubs where slug='batroun'), (select id from courts where name='Padel 3'), '22222222-2222-4222-8222-222222222222',
  (current_date + 2 + time '18:00') at time zone 'Asia/Beirut', (current_date + 2 + time '19:30') at time zone 'Asia/Beirut', 'confirmed', 'app', 45, 1);

-- games: Karim's padel game (needs 2; Maya in), Nour's own game (Rami in, Lea asking), a tennis game
insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, booking_id, join_mode, note, level_min, level_max) values
 ('9a000000-0000-4000-8000-000000000001', (select id from clubs where slug='batroun'), 'padel', '22222222-2222-4222-8222-222222222222',
  (current_date + 2 + time '18:00') at time zone 'Asia/Beirut', (current_date + 2 + time '19:30') at time zone 'Asia/Beirut', 2, 'b0000001-0000-4000-8000-000000000003', 'open', 'Friendly doubles, all levels welcome', 4, 8),
 ('9a000000-0000-4000-8000-000000000002', (select id from clubs where slug='batroun'), 'padel', '11111111-1111-4111-8111-111111111111',
  (current_date + 1 + time '19:00') at time zone 'Asia/Beirut', (current_date + 1 + time '20:30') at time zone 'Asia/Beirut', 2, 'b0000001-0000-4000-8000-000000000001', 'approval', 'Looking for two for doubles', 5, 7),
 ('9a000000-0000-4000-8000-000000000003', 'c1a00000-0000-4000-8000-000000000003', 'tennis', '44444444-4444-4444-8444-444444444444',
  (current_date + 4 + time '17:00') at time zone 'Asia/Beirut', (current_date + 4 + time '18:00') at time zone 'Asia/Beirut', 1, null, 'open', 'Singles, a good rally', 5, 7);
insert into match_players (match_id, profile_id, status) values
 ('9a000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'accepted'),
 ('9a000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'accepted'),
 ('9a000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'pending');
insert into match_messages (match_id, profile_id, body, seq) values
 ('9a000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'I can bring balls. See you at 7.', 1),
 ('9a000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'Great, thanks Rami!', 2),
 ('9a000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'Shall we warm up 10 minutes early?', 3);
insert into notifications (profile_id, kind, match_id, actor_id, body, created_at) values
 ('11111111-1111-4111-8111-111111111111', 'join_request', '9a000000-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'Lea Nassar asked to join your padel game', now() - interval '20 minutes'),
 ('11111111-1111-4111-8111-111111111111', 'booking_confirmed', null, null, 'Your booking at Batroun Padel & Tennis Club is confirmed', now() - interval '3 hours'),
 ('11111111-1111-4111-8111-111111111111', 'player_joined', '9a000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'Rami Fares joined your padel game', now() - interval '1 day');

-- coaches: Georges at Batroun and Tripoli; Rita at Chekka with no WhatsApp number
insert into coaches (id, profile_id, sports, price_usd, bio, levels, whatsapp) values
 ('c0ac0001-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666', '{padel,tennis}', 45, 'Former national team player. Twelve years coaching juniors and adults, from first lessons to tournament play.', '{beginner,intermediate,advanced}', '+96170123456'),
 ('c0ac0001-0000-4000-8000-000000000002', '77777777-7777-4777-8777-777777777777', '{squash,badminton}', 30, 'Squash and badminton coach. Technique, footwork and match play.', '{beginner,intermediate}', null);
insert into coach_clubs (coach_id, club_id, status) values
 ('c0ac0001-0000-4000-8000-000000000001', (select id from clubs where slug='batroun'), 'approved'),
 ('c0ac0001-0000-4000-8000-000000000001', 'c1a00000-0000-4000-8000-000000000001', 'approved'),
 ('c0ac0001-0000-4000-8000-000000000002', 'c1a00000-0000-4000-8000-000000000002', 'approved');
insert into availability_rules (coach_id, weekday, start_time, end_time, club_id)
select 'c0ac0001-0000-4000-8000-000000000001'::uuid, d, '16:00'::time, '20:00'::time, (select id from clubs where slug='batroun') from generate_series(1, 5) d
union all select 'c0ac0001-0000-4000-8000-000000000001', 6, '09:00', '12:00', (select id from clubs where slug='batroun')
union all select 'c0ac0001-0000-4000-8000-000000000002', d, '17:00', '21:00', 'c1a00000-0000-4000-8000-000000000002' from generate_series(1, 4) d;
insert into club_favourites (profile_id, club_id) values ('11111111-1111-4111-8111-111111111111', (select id from clubs where slug='batroun'));
-- covers through club_media (its trigger writes clubs.cover_url)
insert into club_media (club_id, kind, path) values
 ((select id from clubs where slug = 'batroun'), 'cover', 'batroun/cover.jpg'), ('c1a00000-0000-4000-8000-000000000001', 'cover', 'tripoli/cover.jpg'),
 ('c1a00000-0000-4000-8000-000000000003', 'cover', 'amioun/cover.jpg');
insert into auth.users (id, phone) values ('88888888-8888-4888-8888-888888888888', '+96170990008') on conflict do nothing;
update profiles set name='Ziad Karam', rules_accepted_at=now(), age_confirmed_at=now(), age_confirmed_via='app' where id='88888888-8888-4888-8888-888888888888';
