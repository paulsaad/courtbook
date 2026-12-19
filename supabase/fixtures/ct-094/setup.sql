-- ct-094 (Main, 19 Dec): the closed-test environment on staging. ONE transaction, run once (it refuses a second time).
--   psql -v owner=<id> -v desk=<id> -v coach1..coach6=<id> -v player1..player6=<id> -f setup.sql
-- The fourteen sign-ins exist first (on staging the workflow makes them through Supabase Auth: confirmed plus-addresses of
-- MatchSlot's contact mailbox, NO password; Paul signs in to any of them with an email code when needed).
-- Synthetic only:
--   - six invented clubs in North Lebanon, each named "… (test)" with "Test club, not a real venue" as its address;
--   - eighteen courts (padel, tennis, squash, football), peak and off-peak prices, pay at the club;
--   - one owner and one desk account for all six; six approved independent coaches; six players who post games.
-- What a person would do is done through the database's own functions acting as that account. The clubs and the coach
-- approvals are written as server work, as MatchSlot's approval of an application would be (written directly, never
-- through the application queue, so no real administrator gets a notice). Everything is marked
-- fixture_generation = 'dfx-094-ct.1-g1' (0148's fixture mark: never in money or commercial lists). Upcoming desk
-- bookings and open games come from refresh.sql (daily or weekly).
\set ON_ERROR_STOP 1
begin;
select set_config('ct.ids', array[:'owner', :'desk', :'coach1', :'coach2', :'coach3', :'coach4', :'coach5', :'coach6',
                                   :'player1', :'player2', :'player3', :'player4', :'player5', :'player6']::text, true) \g /dev/null
do $$
declare
  ids uuid[] := current_setting('ct.ids')::uuid[];
  ow uuid := ids[1]; dk uuid := ids[2];
  coach uuid[] := ids[3:8]; player uuid[] := ids[9:14];
  me uuid; target text; club uuid; t uuid; i int; c record; k record;
  -- the six clubs: name, slug, district, town, lat, lng, open, close, cutoff (h), max upcoming, description
  clubs_def constant jsonb := '[
    {"name":"North Coast Padel (test)","slug":"ct-north-coast-padel","district":"batroun","town":"Batroun","lat":34.2553,"lng":35.6581,"open":"07:00","close":"23:00","cutoff":6,"max":3,
     "courts":[["Padel 1","padel"],["Padel 2","padel"],["Padel 3","padel"]],"prices":[["07:00","17:00",30],["17:00","23:00",40]]},
    {"name":"Mina Racquet Club (test)","slug":"ct-mina-racquet","district":"tripoli","town":"Tripoli","lat":34.4500,"lng":35.8150,"open":"08:00","close":"23:00","cutoff":12,"max":3,
     "courts":[["Padel A","padel"],["Padel B","padel"],["Tennis 1","tennis"],["Tennis 2","tennis"]],"prices":[["08:00","17:00",25],["17:00","23:00",35]]},
    {"name":"Koura Tennis Courts (test)","slug":"ct-koura-tennis","district":"koura","town":"Amioun","lat":34.2999,"lng":35.8086,"open":"07:00","close":"22:00","cutoff":24,"max":3,
     "courts":[["Court 1","tennis"],["Court 2","tennis"],["Court 3","tennis"]],"prices":[["07:00","16:00",15],["16:00","22:00",20]]},
    {"name":"Zgharta Five-a-side (test)","slug":"ct-zgharta-five","district":"zgharta","town":"Zgharta","lat":34.3975,"lng":35.8953,"open":"09:00","close":"23:00","cutoff":24,"max":2,
     "courts":[["Pitch 1","football"],["Pitch 2","football"]],"prices":[["09:00","17:00",40],["17:00","23:00",60]]},
    {"name":"Chekka Sports Hub (test)","slug":"ct-chekka-hub","district":"batroun","town":"Chekka","lat":34.3317,"lng":35.7333,"open":"08:00","close":"23:00","cutoff":6,"max":3,
     "courts":[["Padel 1","padel"],["Padel 2","padel"],["Squash","squash"],["Football 5","football"]],"prices":[["08:00","17:00",25],["17:00","23:00",35]]},
    {"name":"Kousba Padel Garden (test)","slug":"ct-kousba-padel","district":"koura","town":"Kousba","lat":34.2960,"lng":35.8490,"open":"08:00","close":"23:00","cutoff":6,"max":3,
     "courts":[["Garden 1","padel"],["Garden 2","padel"]],"prices":[["08:00","17:00",28],["17:00","23:00",38]]}
  ]';
  -- the six coaches: name, sports, levels, town, bio, price; offering: kind, sport, minutes, price, capacity; hours
  coaches_def constant jsonb := '[
    {"name":"Coach Rami (test)","sports":["padel"],"levels":["beginner","intermediate"],"district":"batroun","town":"Batroun","price":30,
     "bio":"Padel for beginners and improvers: grip, walls and positioning. Test coach for MatchSlot''s closed test.",
     "offer":[["individual","padel",60,30,1],["group","padel",90,15,4]],"hours":[[1,"16:00","21:00"],[3,"16:00","21:00"],[6,"09:00","13:00"]]},
    {"name":"Coach Lina (test)","sports":["tennis"],"levels":["beginner","intermediate","advanced"],"district":"koura","town":"Amioun","price":25,
     "bio":"Tennis lessons for all levels, technique and match play. Test coach for MatchSlot''s closed test.",
     "offer":[["individual","tennis",60,25,1],["group","tennis",60,12,3]],"hours":[[2,"15:00","20:00"],[4,"15:00","20:00"],[0,"09:00","12:00"]]},
    {"name":"Coach Karim (test)","sports":["football"],"levels":["beginner","intermediate"],"district":"zgharta","town":"Zgharta","price":20,
     "bio":"Small-group football fitness and ball skills. Test coach for MatchSlot''s closed test.",
     "offer":[["group","football",90,10,8]],"hours":[[5,"17:00","21:00"],[6,"10:00","14:00"]]},
    {"name":"Coach Maya (test)","sports":["padel","tennis"],"levels":["beginner"],"district":"tripoli","town":"Tripoli","price":25,
     "bio":"First steps in padel and tennis, relaxed and patient. Test coach for MatchSlot''s closed test.",
     "offer":[["individual","padel",60,25,1],["individual","tennis",60,25,1]],"hours":[[1,"17:00","20:00"],[2,"17:00","20:00"],[4,"17:00","20:00"]]},
    {"name":"Coach Georges (test)","sports":["squash"],"levels":["intermediate","advanced"],"district":"batroun","town":"Chekka","price":20,
     "bio":"Squash drills and match tactics. Test coach for MatchSlot''s closed test.",
     "offer":[["individual","squash",45,20,1]],"hours":[[3,"18:00","21:00"],[6,"16:00","19:00"]]},
    {"name":"Coach Nour (test)","sports":["padel"],"levels":["intermediate","advanced"],"district":"koura","town":"Kousba","price":35,
     "bio":"Padel for competitive players: bandeja, vibora and doubles tactics. Test coach for MatchSlot''s closed test.",
     "offer":[["individual","padel",60,35,1],["group","padel",90,18,4]],"hours":[[0,"10:00","14:00"],[2,"18:00","22:00"],[5,"18:00","22:00"]]}
  ]';
  player_names constant text[] := array['Ziad (test player)', 'Hala (test player)', 'Elie (test player)', 'Rita (test player)', 'Omar (test player)', 'Joelle (test player)'];
begin
  target := coalesce(current_setting('courtbook.fixture_target', true), '');
  if not ((target = 'staging-reviewed' and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'set up the closed-test environment on staging'
           and to_regclass('staging_meta.applied') is not null)
          or (target = 'local-disposable' and current_database() like 'ct094%')) then
    raise exception 'refusing: ct-094 sets up only in a marked local scratch database, or on staging through the reviewed workflow with Paul''s phrase';
  end if;
  if to_regprocedure('set_coach_hours(jsonb)') is null then raise exception 'refusing: the database lacks stage s12 (coaching)'; end if;
  -- 19 Dec (Paul, AUTH-S13): the closed test opens coach sign-up to outside testers, so 0162 (a signed-in account
  -- cannot make itself an independent coach) must be in place first
  if to_regprocedure('coaches_block_guard()') is null or pg_get_functiondef('coaches_block_guard()'::regprocedure) !~ 'independent_at'
     or (target = 'staging-reviewed' and not exists (select 1 from staging_meta.applied where name = '0162_s13_internal_helper_grants.sql')) then
    raise exception 'refusing: the database lacks 0162 (coach independence guard, stage s13)';
  end if;
  if exists (select 1 from clubs where fixture_generation = 'dfx-094-ct.1-g1') then raise exception 'refusing: the closed-test clubs exist (refresh.sql keeps them current)'; end if;
  if exists (select 1 from clubs where slug like 'ct-%') then raise exception 'refusing: a club already uses a ct- address'; end if;
  foreach me in array ids loop
    if not exists (select 1 from profiles where id = me) then raise exception 'refusing: % has no sign-in yet', me; end if;
    if exists (select 1 from club_staff where profile_id = me) or exists (select 1 from bookings where player_id = me or created_by = me)
       or exists (select 1 from coaches where profile_id = me) then
      raise exception 'refusing: % is already in use (the closed-test accounts must be fresh)', me;
    end if;
  end loop;
  -- the people, as each would on first use: name, 18+ answer, community rules, levels
  update profiles set name = 'MatchSlot test owner' where id = ow;
  update profiles set name = 'MatchSlot test desk' where id = dk;
  for i in 1..6 loop
    update profiles set name = coaches_def->(i - 1)->>'name' where id = coach[i];
    update profiles set name = player_names[i] where id = player[i];
  end loop;
  foreach me in array ids loop
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', me::text, true);
    perform confirm_age(true, 'app'); perform accept_community_rules();
    perform set_player_level('padel', 3 + (abs(hashtext(me::text)) % 3)); perform set_player_level('tennis', 3 + (abs(hashtext(me::text || 't')) % 3));
    perform set_player_level('football', 4); perform set_player_level('squash', 3);
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  end loop;
  -- the clubs (server work, as MatchSlot's approval of an application would be): pay at the club, no contact phone
  for c in select * from jsonb_array_elements(clubs_def) with ordinality as x(j, n) loop
    select id into t from towns where district_code = c.j->>'district' and name_en = c.j->>'town';
    if t is null then raise exception 'refusing: town % is missing', c.j->>'town'; end if;
    insert into clubs (name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes,
                       booking_window_days, hold_minutes, max_upcoming_bookings, service_fee_usd, payment_mode, is_demo, active, town_id,
                       address, lat, lng, description, approval_reason, first_published_at, fixture_generation)
    values (c.j->>'name', c.j->>'slug', 'Asia/Beirut', 30, (c.j->>'cutoff')::int, (c.j->>'open')::time,
            case when c.j->>'close' = '24:00' then time '23:59:59' else (c.j->>'close')::time end, 60, 120, 14, 10, (c.j->>'max')::int, 0,
            'at_desk', false, true, t, 'Test club, not a real venue (' || (c.j->>'town') || ')', (c.j->>'lat')::numeric, (c.j->>'lng')::numeric,
            'A test club for MatchSlot''s closed test. It is not a real venue: bookings here are practice only.',
            'ct-094 synthetic closed-test club', now(), 'dfx-094-ct.1-g1')
    returning id into club;
    i := 0;
    for k in select * from jsonb_array_elements(c.j->'courts') loop
      i := i + 1;
      insert into courts (club_id, name, sport, active, sort) values (club, k.value->>0, (k.value->>1)::sport, true, i);
    end loop;
    i := 0;
    for k in select * from jsonb_array_elements(c.j->'prices') loop
      i := i + 1;
      insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, label, sort)
      values (club, 127, (k.value->>0)::time, case when k.value->>1 = '24:00' then time '23:59:59' else (k.value->>1)::time end,
              (k.value->>2)::numeric, case when i = 1 then 'Off-peak' else 'Peak' end, i);
    end loop;
    insert into club_staff (club_id, profile_id, role) values (club, ow, 'owner'), (club, dk, 'receptionist');
  end loop;
  -- the coaches: approval written as MatchSlot's would be; then their own set-up through their functions
  for i in 1..6 loop
    select id into t from towns where district_code = coaches_def->(i - 1)->>'district' and name_en = coaches_def->(i - 1)->>'town';
    insert into coach_applications (applicant, status, revision, data, reason, decided_at)
    values (coach[i], 'approved', 1, jsonb_build_object('sports', coaches_def->(i - 1)->'sports', 'levels', coaches_def->(i - 1)->'levels',
             'town_id', t, 'bio', coaches_def->(i - 1)->>'bio', 'price_usd', (coaches_def->(i - 1)->>'price')::numeric), 'ct-094 synthetic closed-test coach', now());
    insert into coaches (profile_id, sports, levels, town_id, bio, whatsapp, price_usd, independent_at, active)
    values (coach[i], array(select jsonb_array_elements_text(coaches_def->(i - 1)->'sports'))::sport[],
            array(select jsonb_array_elements_text(coaches_def->(i - 1)->'levels'))::player_level[], t, coaches_def->(i - 1)->>'bio', null,
            (coaches_def->(i - 1)->>'price')::numeric, now(), true);
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', coach[i]::text, true);
    for k in select * from jsonb_array_elements(coaches_def->(i - 1)->'offer') loop
      perform save_coach_offering(null, k.value->>0, k.value->>1, (k.value->>2)::int, (k.value->>3)::numeric, (k.value->>4)::int);
    end loop;
    perform set_coach_hours((select jsonb_agg(jsonb_build_object('weekday', (h->>0)::int, 'start', h->>1, 'end', h->>2))
                               from jsonb_array_elements(coaches_def->(i - 1)->'hours') h));
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  end loop;
  raise notice 'ct-094 set up: % clubs, % courts, % coaches', (select count(*) from clubs where fixture_generation = 'dfx-094-ct.1-g1'),
    (select count(*) from courts co join clubs cb on cb.id = co.club_id where cb.fixture_generation = 'dfx-094-ct.1-g1'),
    (select count(*) from coaches where profile_id = any(coach));
end $$;
commit;
