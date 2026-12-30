-- The store reviewers' club on PRODUCTION (Main, 30 Dec; prepared, never run). Needs its own GO, after the launch.
-- Before: Supabase (LIVE project) -> Authentication -> Users -> Add user -> Create new user, twice: address, password, "Auto Confirm
-- User" on. The passwords go only into the store forms. Then sign in once with each in the app: 18+ and community rules.
-- Then: replace the two addresses below, SQL Editor -> paste all -> Run. One transaction; a second run is refused.
-- WHO SEES IT: the club is marked demo, and demo clubs are hidden on production. Only its own staff and MatchSlot's admins see it.
-- Both reviewers are on its staff, so both find it, book there and play a game there. No player, visitor or club ever sees it.
begin;
do $$
declare
  a_owner  text := 'REPLACE-reviewer-club@example.com';     -- signs in as the club's owner
  a_player text := 'REPLACE-reviewer-player@example.com';   -- signs in as a player (receptionist of this club, so it is visible)
  o uuid; p uuid; k uuid; t uuid;
begin
  if to_regclass('staging_meta.applied') is not null then raise exception 'this is staging: nothing done'; end if;
  if to_regclass('release_meta.applied') is null or not exists (select 1 from release_meta.applied where name like '0178\_%') then raise exception 'production is not at 0178 yet: nothing done'; end if;
  if not demo_clubs_hidden() then raise exception 'demo clubs are not hidden: nothing done'; end if;
  if exists (select 1 from clubs where slug = 'matchslot-review') then raise exception 'the review club exists already: nothing done'; end if;
  select id into o from auth.users where lower(email) = lower(a_owner); select id into p from auth.users where lower(email) = lower(a_player);
  if o is null or p is null or o = p then raise exception 'one of the two addresses has no sign-in yet: nothing done'; end if;
  if exists (select 1 from profiles where id in (o, p) and (age_confirmed_at is null or rules_accepted_at is null)) then raise exception 'sign in once with each account first (18+ and community rules): nothing done'; end if;
  if exists (select 1 from club_staff where profile_id in (o, p)) or exists (select 1 from profiles where id in (o, p) and 'admin' = any(roles)) then raise exception 'one of the two accounts already works for a club or is an admin: nothing done'; end if;
  select id into t from towns order by name_en limit 1;
  insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days,
                     max_upcoming_bookings, service_fee_usd, payment_mode, is_demo, active, town_id, address, approval_reason)
  values ('MatchSlot Review Club', 'matchslot-review', 30, 6, '08:00', '23:00', 60, 120, 14, 20, 0, 'at_desk', true, true, t, 'Test club for app reviewers', 'store reviewers'' test club, hidden from everyone else')
  returning id into k;
  insert into courts (club_id, name, sport, sort) values (k, 'Padel 1', 'padel', 1), (k, 'Tennis 1', 'tennis', 2);
  insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, label) values (k, 127, '08:00', '17:00', 20, 'Off-peak'), (k, 127, '17:00', '23:00', 30, 'Peak');
  insert into club_staff (club_id, profile_id, role) values (k, o, 'owner'), (k, p, 'receptionist');
  update profiles set name = 'Store reviewer (club)' where id = o; update profiles set name = 'Store reviewer (player)' where id = p;
end $$;
commit;
select 'review club ready' as result, c.is_demo as marked_demo, demo_clubs_hidden() as hidden_from_others, (select count(*) from courts where club_id = c.id) as courts,
       (select count(*) from club_staff where club_id = c.id) as reviewers, club_readable_by_me(c.id, c.is_demo) as a_visitor_sees_it_must_be_false
from clubs c where c.slug = 'matchslot-review';
