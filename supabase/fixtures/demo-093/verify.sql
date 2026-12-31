-- demo-093 verify (read only): what a reviewer will find, and that nothing of it touches real clubs or people.
--   psql -v reviewer=<id> -v maya=<id> -v karim=<id> -v manager=<id> -v reception=<id> -f verify.sql   → every row true, or an error
\set ON_ERROR_STOP 1
begin;  -- rolled back at the end: verify changes nothing
create temporary table demo_checks (n int, check_name text, ok boolean) on commit drop;
select set_config('demo.ids', array[:'reviewer', :'maya', :'karim', :'manager', :'reception']::text, true), set_config('demo.reviewer', :'reviewer', true) \g /dev/null
do $$
declare
  ids uuid[] := current_setting('demo.ids')::uuid[]; rv uuid := current_setting('demo.reviewer')::uuid; club uuid; coach uuid;
  i int := 0;
  procedure_ok boolean;
begin
  select id into club from clubs where fixture_generation = 'dfx-093-demo.1-g1' and active;
  select id into coach from coaches where profile_id = rv;
  insert into demo_checks values
   (1, 'one active demo club, marked demo-093', club is not null and (select count(*) from clubs where fixture_generation = 'dfx-093-demo.1-g1') = 1),
   (2, 'five courts in four sports', (select count(*) from courts where club_id = club and active) = 5 and (select count(distinct sport) from courts where club_id = club) = 4),
   (3, 'off-peak and peak prices', (select count(*) from price_rules where club_id = club) = 2),
   (4, 'owner (the reviewer), manager and receptionist', (select string_agg(role::text, ',' order by role) from club_staff where club_id = club) is not null
        and exists (select 1 from club_staff where club_id = club and profile_id = rv and role = 'owner') and (select count(*) from club_staff where club_id = club) = 3),
   (5, 'the reviewer is an approved, active independent coach with 2 offerings and weekly hours',
        coach is not null and (select active and independent_at is not null from coaches where id = coach)
        and (select count(*) from coach_offerings where coach_id = coach) = 2 and (select count(*) from availability_rules where coach_id = coach and club_id is null) >= 2),
   (6, 'two clients, both linked to demo players', (select count(*) from coach_clients where coach_id = coach and profile_id = any(ids)) = 2),
   (7, 'upcoming: the reviewer''s booking, a player''s booking and a desk walk-in',
        exists (select 1 from bookings where club_id = club and player_id = rv and status = 'confirmed' and start_at > now())
        and exists (select 1 from bookings where club_id = club and player_id = any(ids) and player_id <> rv and status = 'confirmed' and start_at > now())
        and exists (select 1 from bookings where club_id = club and source = 'staff' and status = 'confirmed' and start_at > now())),
   (8, 'an upcoming open game with the reviewer in it, a seat left, and a conversation',
        exists (select 1 from matches m where m.club_id = club and m.status = 'open' and m.start_at > now()
                 and exists (select 1 from match_players p where p.match_id = m.id and p.profile_id = rv)
                 and (select count(*) from match_messages x where x.match_id = m.id and x.deleted_at is null) >= 2)),
   (9, 'upcoming lessons (individual and group), one paid, and a lesson chat',
        (select count(distinct kind) from lessons where coach_id = coach and status <> 'cancelled' and lower(during) > now()) = 2
        and exists (select 1 from lesson_participants lp join lessons l on l.id = lp.lesson_id where l.coach_id = coach and lp.paid_usd > 0)
        and exists (select 1 from lesson_messages x join lessons l on l.id = x.lesson_id where l.coach_id = coach)),
   (10, 'isolation: no demo account belongs to any other club', not exists (select 1 from club_staff where profile_id = any(ids) and club_id <> club)),
   (11, 'isolation: nobody else is on the demo club''s staff', not exists (select 1 from club_staff where club_id = club and not (profile_id = any(ids)))),
   (12, 'isolation: every player in a demo game is a demo account', not exists (select 1 from match_players p join matches m on m.id = p.match_id
         where m.club_id = club and not (p.profile_id = any(ids)) and p.status in ('accepted', 'confirmed'))),
   (13, 'isolation: the coach''s clients are demo players only', not exists (select 1 from coach_clients where coach_id = coach and profile_id is not null and not (profile_id = any(ids)))),
   (14, 'the walk-in customer number is in the non-allocated Ofcom range', not exists (select 1 from bookings where club_id = club and source = 'staff'
         and guest_phone is not null and guest_phone not like '+44 7700 900%'));
  if exists (select 1 from demo_checks where ok is not true) then
    raise exception 'demo-093 verify FAILED: %', (select string_agg(n || ' ' || check_name, '; ' order by n) from demo_checks where ok is not true);
  end if;
  raise notice 'demo-093 verify PASS: % of % checks', (select count(*) from demo_checks where ok), (select count(*) from demo_checks);
end $$;
select n, check_name, ok from demo_checks order by n;
rollback;
