-- ct-094 verify (read only): what testers will find, and that nothing of it touches real clubs or people.
--   psql -v owner=<id> -v desk=<id> -v coach1..coach6=<id> -v player1..player6=<id> -f verify.sql
begin;  -- rolled back at the end: verify changes nothing
create temporary table ct_checks (n int, check_name text, ok boolean) on commit drop;
select set_config('ct.ids', array[:'owner', :'desk', :'coach1', :'coach2', :'coach3', :'coach4', :'coach5', :'coach6',
                                   :'player1', :'player2', :'player3', :'player4', :'player5', :'player6']::text, true) \g /dev/null
do $$
declare
  ids uuid[] := current_setting('ct.ids')::uuid[]; ow uuid := ids[1]; dk uuid := ids[2];
  coach uuid[] := ids[3:8]; pl uuid[] := ids[9:14];
  clubs_ uuid[];
begin
  select array_agg(id) into clubs_ from clubs where fixture_generation = 'dfx-094-ct.1-g1' and active;
  insert into ct_checks values
   (1, 'six live closed-test clubs, all named "(test)", none a demo club', coalesce(array_length(clubs_, 1), 0) = 6
        and not exists (select 1 from clubs where id = any(clubs_) and (name not like '% (test)' or is_demo or address not like 'Test club, not a real venue%'))),
   (2, 'eighteen active courts in four sports', (select count(*) from courts where club_id = any(clubs_) and active) = 18
        and (select count(distinct sport) from courts where club_id = any(clubs_)) = 4),
   (3, 'every club: peak and off-peak prices, pay at the club, published', not exists (select 1 from clubs c where c.id = any(clubs_)
        and ((select count(*) from price_rules p where p.club_id = c.id) <> 2 or c.payment_mode <> 'at_desk' or c.first_published_at is null))),
   (4, 'staff: exactly the test owner and the test desk at every club', not exists (select 1 from clubs c where c.id = any(clubs_)
        and ((select count(*) from club_staff s where s.club_id = c.id) <> 2
             or not exists (select 1 from club_staff s where s.club_id = c.id and s.profile_id = ow and s.role = 'owner')
             or not exists (select 1 from club_staff s where s.club_id = c.id and s.profile_id = dk and s.role = 'receptionist')))),
   (5, 'six approved, active independent coaches, each with offerings and weekly hours, no WhatsApp number',
        (select count(*) from coaches c where c.profile_id = any(coach) and c.active and c.independent_at is not null and c.whatsapp is null
          and exists (select 1 from coach_offerings o where o.coach_id = c.id)
          and exists (select 1 from availability_rules a where a.coach_id = c.id and a.club_id is null)) = 6),
   (6, 'upcoming desk walk-ins at every club in the next seven days (at least five each)', not exists (select 1 from unnest(clubs_) x(c)
        where (select count(*) from bookings b where b.club_id = x.c and b.source = 'staff' and b.created_by = dk and b.status = 'confirmed'
               and b.start_at > now() and b.start_at < now() + interval '7 days') < 5)),
   (7, 'the clubs are mostly free: under half of the next seven evenings'' court-hours are taken by walk-ins',
        (select coalesce(sum(extract(epoch from b.end_at - b.start_at)), 0) / 3600 from bookings b
          where b.club_id = any(clubs_) and b.source = 'staff' and b.created_by = dk and b.status = 'confirmed'
            and b.start_at > now() and b.start_at < now() + interval '7 days') < 18 * 7 * 4 / 2.0),
   (8, 'at least two upcoming open games at every club, posted by test players', not exists (select 1 from unnest(clubs_) x(c)
        where (select count(*) from matches m where m.club_id = x.c and m.status = 'open' and m.start_at > now() and m.organizer_id = any(pl)) < 2)),
   -- (checks 6 and 7 look at the next seven days: a weekly refresh fills fourteen)
   (9, 'isolation: no test account works at any other club', not exists (select 1 from club_staff where profile_id = any(ids) and not (club_id = any(clubs_)))),
   (10, 'isolation: nobody else is on a closed-test club''s staff', not exists (select 1 from club_staff where club_id = any(clubs_) and not (profile_id = any(ids)))),
   (11, 'isolation: test coaches have no clients and no lessons (testers are never added by the fixture)',
        not exists (select 1 from coach_clients cc join coaches c on c.id = cc.coach_id where c.profile_id = any(coach))
        and not exists (select 1 from lessons l join coaches c on c.id = l.coach_id where c.profile_id = any(coach))),
   (12, 'walk-in customers: "(test)" names and numbers in the non-allocated Ofcom range only', not exists (select 1 from bookings
        where club_id = any(clubs_) and source = 'staff' and created_by = dk and (guest_name not like '% (test)' or coalesce(guest_phone, '') not like '+44 7700 900%'))),
   (13, 'no administrator notice came from the fixture (no coach application is waiting)', not exists (select 1 from coach_applications
        where applicant = any(coach) and status <> 'approved')),
   (14, 'the test accounts have no phone number and are 18+ confirmed', not exists (select 1 from profiles where id = any(ids)
        and (coalesce(phone, '') <> '' or age_confirmed_at is null)));
  if exists (select 1 from ct_checks where ok is not true) then
    raise exception 'ct-094 verify FAILED: %', (select string_agg(n || ' ' || check_name, '; ' order by n) from ct_checks where ok is not true);
  end if;
  raise notice 'ct-094 verify PASS: % of % checks', (select count(*) from ct_checks where ok), (select count(*) from ct_checks);
end $$;
select n, check_name, ok from ct_checks order by n;
rollback;
