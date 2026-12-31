-- MatchSlot 0.9.0 closed test (WS10, 16 Dec night): three demo clubs on STAGING so closed testers have something real
-- to book. PREPARED, NEVER RUN: runs only with Paul's separate GO, after stage s9 is applied and attested on staging.
-- Every write goes through the same functions the app uses, signed in as the demo clubs' owner (an account Paul creates
-- on staging first by signing up in the closed-test app). Idempotent: a club that already exists is left alone.
--   psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -v owner_email='...' -v contact_phone='...' -f supabase/live/closedtest_demo_clubs.sql
-- contact_phone: a number Paul controls (testers see it on the club page); the e-mail shown is support@matchslot.app.
-- Refuses unless this database carries the staging marker with 0153 recorded (live has no marker: live-db.yml).
\set ON_ERROR_STOP on
begin;
do $$ begin
  if to_regclass('staging_meta.applied') is null then raise exception 'REFUSED: no staging marker: this is not staging'; end if;
  if not exists (select 1 from staging_meta.applied where name = '0153_s9_internal_helper_grants.sql') then raise exception 'REFUSED: stage s9 is not applied here'; end if;
end $$;
select id as owner_id from auth.users where lower(email) = lower(:'owner_email') \gset
select set_config('ct.owner', :'owner_id', true);
do $$ begin
  if not exists (select 1 from profiles where id = current_setting('ct.owner')::uuid and age_confirmed_at is not null) then raise exception 'REFUSED: the owner account has not confirmed 18+'; end if;
end $$;
create temporary table ct_clubs (slug text, name text, sport text, town text, lat numeric, lng numeric, price numeric) on commit drop;
insert into ct_clubs values
  ('ct-padel-tripoli', 'MatchSlot Test Padel (not a real venue)', 'padel', 'Tripoli', 34.4367, 35.8302, 20),
  ('ct-tennis-batroun', 'MatchSlot Test Tennis (not a real venue)', 'tennis', 'Batroun', 34.2553, 35.6586, 15),
  ('ct-squash-byblos', 'MatchSlot Test Squash (not a real venue)', 'squash', 'Jbeil (Byblos)', 34.1230, 35.6519, 12);
do $$ begin
  if exists (select 1 from ct_clubs c where not exists (select 1 from towns t where t.name_en = c.town)) then raise exception 'REFUSED: a demo town is unknown'; end if;
end $$;
-- the clubs (approved, unpublished) and their owner, as an approval would leave them
insert into clubs (name, slug, active, approved_at, country, town_id, lat, lng)
select c.name, c.slug, false, now(), 'LB', (select t.id from towns t where t.name_en = c.town limit 1), c.lat, c.lng from ct_clubs c
 where not exists (select 1 from clubs x where x.slug = c.slug);
insert into club_staff (club_id, profile_id, role) select x.id, :'owner_id'::uuid, 'owner' from clubs x join ct_clubs c on c.slug = x.slug
 where not exists (select 1 from club_staff s where s.club_id = x.id and s.role = 'owner');
grant select on ct_clubs to authenticated;   -- read while signed in as the owner below
-- set-up as the owner, through the app's functions
set local role authenticated;
select set_config('request.jwt.claim.sub', :'owner_id', true);
select update_club_settings(x.id, '08:00', '23:00', 30, 60, 120, 6, 10, 14, 'Test venue: bookings are not real', x.town_id, x.lat, x.lng)
  from clubs x join ct_clubs c on c.slug = x.slug where not x.active;
insert into courts (club_id, name, sport) select x.id, 'Court ' || n, c.sport from clubs x join ct_clubs c on c.slug = x.slug, generate_series(1, 2) n
 where not x.active and not exists (select 1 from courts k where k.club_id = x.id);
select set_club_base_prices(x.id, c.price, '[]'::jsonb, true) from clubs x join ct_clubs c on c.slug = x.slug where not x.active;
select set_club_venue(x.id, 'A test club for the MatchSlot closed test. Nothing booked here is real.', 'Test venue', 'Test address', true, false, false, true, false, true, true)
  from clubs x join ct_clubs c on c.slug = x.slug where not x.active;
select set_club_contact(x.id, :'contact_phone', 'support@matchslot.app') from clubs x join ct_clubs c on c.slug = x.slug where not x.active;
select club_set_published(x.id, true, null) from clubs x join ct_clubs c on c.slug = x.slug where not x.active;
reset role;
select x.slug, x.active, coalesce(club_publish_blockers(x.id), 'ready') as setup, (select count(*) from courts k where k.club_id = x.id) as courts
  from clubs x join ct_clubs c on c.slug = x.slug order by x.slug;
do $$ begin
  if exists (select 1 from clubs where slug like 'ct-%' and (not active or club_publish_blockers(id) is not null)) then raise exception 'a demo club is not set up and published: nothing kept'; end if;
end $$;
commit;
