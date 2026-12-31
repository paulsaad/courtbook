-- demo-093 (19 Dec, WS7): the store reviewers' and demonstration club. ONE transaction, run once (refuses a second time).
--   psql -v reviewer=<the reviewer's sign-in id> -v manager=<id> -v reception=<id> -v maya=<id> -v karim=<id> -f setup.sql
-- The five sign-ins exist first (staging: made through Supabase Auth by the workflow; never real people's addresses).
-- Synthetic only: one club "Cedars Sports Club (demo)" with padel, tennis, squash and football, peak and off-peak prices,
-- the reviewer as its owner AND an approved independent coach (offerings, weekly hours, two linked clients), a manager and
-- a receptionist, two players. Everything a person would do is done through the database's own functions acting as that
-- account; only the club itself and the coach approval are written as server work (as an approval by MatchSlot would be),
-- marked fixture_generation = 'dfx-093-demo.1-g1'. Bookings, games, lessons and chats are made by refresh.sql (weekly).
\set ON_ERROR_STOP 1
begin;
select set_config('demo.reviewer', :'reviewer', true), set_config('demo.manager', :'manager', true), set_config('demo.reception', :'reception', true),
       set_config('demo.maya', :'maya', true), set_config('demo.karim', :'karim', true) \g /dev/null
do $$
declare
  rv uuid := current_setting('demo.reviewer')::uuid; mg uuid := current_setting('demo.manager')::uuid; rc uuid := current_setting('demo.reception')::uuid;
  my uuid := current_setting('demo.maya')::uuid; kr uuid := current_setting('demo.karim')::uuid;
  club uuid; town uuid; cl1 uuid; cl2 uuid; code text; target text;
  me uuid;
begin
  target := coalesce(current_setting('courtbook.fixture_target', true), '');
  if not ((target = 'staging-reviewed' and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'set up the demo club on staging'
           and to_regclass('staging_meta.applied') is not null)
          or (target = 'local-disposable' and current_database() like 'demo093%')) then
    raise exception 'refusing: demo-093 sets up only in a marked local scratch database, or on staging through the reviewed workflow with Paul''s phrase';
  end if;
  if to_regprocedure('create_lesson(text,text,timestamp with time zone,integer,integer,uuid,text,uuid,uuid[],numeric,text)') is null then
    raise exception 'refusing: the database lacks stage s12 (coaching)';
  end if;
  if exists (select 1 from clubs where fixture_generation = 'dfx-093-demo.1-g1') then raise exception 'refusing: the demo club exists (refresh.sql keeps it current)'; end if;
  foreach me in array array[rv, mg, rc, my, kr] loop
    if not exists (select 1 from profiles where id = me) then raise exception 'refusing: % has no sign-in yet', me; end if;
    if exists (select 1 from club_staff where profile_id = me) or exists (select 1 from bookings where player_id = me or created_by = me)
       or exists (select 1 from coaches where profile_id = me) then
      raise exception 'refusing: % is already in use (the demo accounts must be fresh)', me;
    end if;
  end loop;
  select id into town from towns where district_code = 'bsharri' and name_en = 'Tourza';
  if town is null then select id into town from towns order by name_en limit 1; end if;
  -- the people (as each would on their first use: name, 18+ answer, community rules, a level)
  update profiles set name = 'Rana Haddad (reviewer)' where id = rv;
  update profiles set name = 'Nadim (demo manager)' where id = mg;
  update profiles set name = 'Lea (demo reception)' where id = rc;
  update profiles set name = 'Maya (demo player)' where id = my;
  update profiles set name = 'Karim (demo player)' where id = kr;
  foreach me in array array[rv, mg, rc, my, kr] loop
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', me::text, true);
    perform confirm_age(true, 'app'); perform accept_community_rules();
    perform set_player_level('padel', 5); perform set_player_level('tennis', 4);
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  end loop;
  -- the club (server work, as MatchSlot's approval of an application would be): pay at the club, no contact phone
  insert into clubs (name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes,
                     booking_window_days, hold_minutes, max_upcoming_bookings, service_fee_usd, payment_mode, is_demo, active, town_id,
                     address, lat, lng, approval_reason, fixture_generation)
  values ('Cedars Sports Club (demo)', 'demo-cedars', 'Asia/Beirut', 30, 6, '07:00', '23:00', 60, 120, 14, 10, 20, 0, 'at_desk', false, true, town,
          'Demo road, Tourza (not a real club)', 34.27, 35.97, 'demo-093 synthetic demonstration club', 'dfx-093-demo.1-g1') returning id into club;
  insert into courts (club_id, name, sport, active, sort) values
    (club, 'Padel 1', 'padel', true, 1), (club, 'Padel 2', 'padel', true, 2), (club, 'Tennis 1', 'tennis', true, 3),
    (club, 'Squash', 'squash', true, 4), (club, 'Football 5', 'football', true, 5);
  insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, label) values
    (club, 127, '07:00', '17:00', 30, 'Off-peak'), (club, 127, '17:00', '23:00', 40, 'Peak');
  insert into club_staff (club_id, profile_id, role) values (club, rv, 'owner'), (club, mg, 'manager'), (club, rc, 'receptionist');
  -- the reviewer as an approved independent coach: written as MatchSlot's approval would (server work). Not through
  -- submit_coach_application: that would put "New coach application to review" in every real administrator's Bell.
  insert into coach_applications (applicant, status, revision, data, reason, decided_at)
  values (rv, 'approved', 2, jsonb_build_object('sports', jsonb_build_array('tennis', 'padel'), 'levels', jsonb_build_array('beginner', 'intermediate'),
           'town_id', town, 'bio', 'Tennis and padel coach for beginners and improvers (demo).', 'price_usd', 30), 'demo-093 synthetic fixture', now());
  insert into coaches (profile_id, sports, levels, town_id, bio, whatsapp, price_usd, independent_at, active)
  values (rv, '{tennis,padel}', '{beginner,intermediate}', town, 'Tennis and padel coach for beginners and improvers (demo).', null, 30, now(), true);
  -- the coach's own set-up, through their functions: offerings, hours, two clients linked by their codes
  execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', rv::text, true);
  perform save_coach_offering(null, 'individual', 'tennis', 60, 30, 1);
  perform save_coach_offering(null, 'group', 'padel', 90, 15, 4);
  perform set_coach_hours('[{"weekday":1,"start":"16:00","end":"21:00"},{"weekday":3,"start":"16:00","end":"21:00"},{"weekday":6,"start":"09:00","end":"13:00"}]'::jsonb);
  cl1 := save_coach_client(null, 'Maya', null, 'Working on her backhand');
  cl2 := save_coach_client(null, 'Karim', null, null);
  code := coach_client_link_code(cl1);
  execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', my::text, true);
  perform accept_coach_client_link(code);
  execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', rv::text, true);
  code := coach_client_link_code(cl2);
  execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', kr::text, true);
  perform accept_coach_client_link(code);
  execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'demo-093 set up: club %, coach %, clients %, %', club, (select id from coaches where profile_id = rv), cl1, cl2;
end $$;
commit;
