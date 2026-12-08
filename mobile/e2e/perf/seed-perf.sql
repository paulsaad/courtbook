-- Synthetic LARGE dataset for the performance campaign (LOCAL test database only; build.sh recreates it each run).
-- Loaded after the journey seeds, only by e2e/perf/run.sh. Size by psql variable: -v clubs=100 (default 100).
-- P (f0…f0) is the measured player; F01..F40 are other synthetic players.
\set ON_ERROR_STOP 1
\if :{?clubs} \else \set clubs 100 \endif
insert into auth.users (id, phone) values ('f0000000-0000-4000-8000-0000000000f0', '+96171000090');
insert into auth.users (id, phone)
select format('f1%s-0000-4000-8000-%s', lpad(i::text, 6, '0'), lpad(i::text, 12, '0'))::uuid, '+9617120' || lpad(i::text, 4, '0')
  from generate_series(1, 40) i;
update profiles set name = 'Synthetic ' || case when id = 'f0000000-0000-4000-8000-0000000000f0' then 'Perf' else 'F' || right(id::text, 2) end,
       rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'f%-0000-4000-8000-%';
-- N perf clubs (on top of the journey seeds' 2 fixture clubs), 6 courts each over 3 sports, one price rule
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours)
select format('ca%s-0000-4000-8000-%s', lpad(i::text, 6, '0'), lpad(i::text, 12, '0'))::uuid, 'Perf Club ' || lpad(i::text, 3, '0'),
       'perf-club-' || i, 'at_desk', 'Asia/Beirut', 6
  from generate_series(1, :clubs) i;
insert into courts (club_id, name, sport)
select c.id, 'Court ' || n, (array['padel','padel','tennis','tennis','squash','badminton'])[n]::sport
  from clubs c, generate_series(1, 6) n where c.slug like 'perf-club-%';
insert into price_rules (club_id, start_time, end_time, price_usd, label)
select id, '08:00', '23:00', 25, 'All day' from clubs where slug like 'perf-club-%';
-- history and lists are seeded data, not app actions: the booking/game/notice triggers (slot validation in the past,
-- notices, push marks) are skipped for these rows only; constraints (exclusion on court + time) still apply
set session_replication_role = replica;
-- P's history: 300 past bookings (mixed outcomes), one per day per court so nothing overlaps
insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd)
select ct.club_id, ct.id, 'f0000000-0000-4000-8000-0000000000f0',
       (current_date - i + time '18:00') at time zone 'Asia/Beirut', (current_date - i + time '19:30') at time zone 'Asia/Beirut',
       (array['confirmed','confirmed','confirmed','cancelled','no_show'])[1 + i % 5]::booking_status, 'app', 25, 0
  from generate_series(1, 300) i
  join lateral (select id, club_id from courts where club_id::text like 'ca%' order by id offset (i % least(50, (select count(*) from courts where club_id::text like 'ca%')::int)) limit 1) ct on true;
-- 60 open games over the next days by F01..F40, and G30: P's 30-player game (29 others accepted)
insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, join_mode, note)
select format('9a%s-0000-4000-8000-%s', lpad(i::text, 6, '0'), lpad(i::text, 12, '0'))::uuid,
       (select id from clubs where slug like 'perf-club-%' order by slug offset (i % greatest(:clubs, 1)) limit 1), 'padel',
       format('f1%s-0000-4000-8000-%s', lpad((1 + i % 40)::text, 6, '0'), lpad((1 + i % 40)::text, 12, '0'))::uuid,
       (current_date + 1 + i % 10 + time '19:00') at time zone 'Asia/Beirut', (current_date + 1 + i % 10 + time '20:30') at time zone 'Asia/Beirut',
       3, 'open', 'Perf game ' || i
  from generate_series(1, 60) i;
insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, join_mode, note)
values ('9b000000-0000-4000-8000-0000000000b3', 'c0000000-0000-4000-8000-00000000000c', 'football', 'f0000000-0000-4000-8000-0000000000f0',
        (current_date + 3 + time '20:00') at time zone 'Asia/Beirut', (current_date + 3 + time '21:30') at time zone 'Asia/Beirut', 29, 'open', 'Thirty players');
insert into match_players (match_id, profile_id, status)
select '9b000000-0000-4000-8000-0000000000b3', format('f1%s-0000-4000-8000-%s', lpad(i::text, 6, '0'), lpad(i::text, 12, '0'))::uuid, 'accepted'
  from generate_series(1, 29) i;
-- 500 notifications for P (100 unread) of the kinds the Bell lists, about the 30-player game, newest first; plus 200
-- chat notices (kind match_message: Messages counts them, the Bell list leaves them out)
insert into notifications (profile_id, kind, match_id, actor_id, body, created_at, read_at)
select 'f0000000-0000-4000-8000-0000000000f0', (array['join_request','player_joined','player_left','join_accepted','court_resolved'])[1 + i % 5],
       '9b000000-0000-4000-8000-0000000000b3', format('f1%s-0000-4000-8000-%s', lpad((1 + i % 29)::text, 6, '0'), lpad((1 + i % 29)::text, 12, '0'))::uuid,
       'Perf notice ' || i, now() - make_interval(mins => i), case when i > 100 then now() - make_interval(mins => i - 1) end
  from generate_series(1, 500) i;
insert into notifications (profile_id, kind, match_id, body, created_at)
select 'f0000000-0000-4000-8000-0000000000f0', 'match_message', '9b000000-0000-4000-8000-0000000000b3', 'Perf chat ' || i, now() - make_interval(mins => i)
  from generate_series(1, 200) i;
set session_replication_role = origin;
