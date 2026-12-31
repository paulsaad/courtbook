-- (loaded after seed-games.sql: file names sort it later) Coach discovery fixtures (LOCAL test database only): S (the club's staff user) is also a coach at the synthetic club,
-- approved, with weekday evening availability; a second coach whose club link is still pending is never listed.
\set ON_ERROR_STOP 1
insert into coaches (id, profile_id, sports, price_usd, bio, levels, whatsapp)
values ('c0ac0000-0000-4000-8000-0000000000c1', '50000000-0000-4000-8000-000000000005', '{padel,tennis}', 40, 'Synthetic coach bio', '{beginner,intermediate}', '+96170000001'),
       ('c0ac0000-0000-4000-8000-0000000000c2', 'dd000000-0000-4000-8000-0000000000dd', '{squash}', 25, 'Pending coach', '{beginner}', null);
update profiles set name = 'Synthetic Coach Sam' where id = '50000000-0000-4000-8000-000000000005';
insert into coach_clubs (coach_id, club_id, status) values
  ('c0ac0000-0000-4000-8000-0000000000c1', 'c0000000-0000-4000-8000-00000000000c', 'approved'),
  ('c0ac0000-0000-4000-8000-0000000000c2', 'c0000000-0000-4000-8000-00000000000c', 'pending');
insert into availability_rules (coach_id, weekday, start_time, end_time, club_id)
select 'c0ac0000-0000-4000-8000-0000000000c1', d, '17:00', '20:00', 'c0000000-0000-4000-8000-00000000000c' from generate_series(0, 6) d;
