-- demo-093 weekly refresh (19 Dec, WS7). ONE transaction; safe to run any time (idempotent): it adds only what the next
-- seven days lack, so the demo always shows upcoming bookings, an open game with a conversation, and lessons with a chat.
-- What became past stays as history (past bookings, lessons with attendance and payments), as for a real club.
--   psql -v reviewer=<id> -v maya=<id> -v karim=<id> -v reception=<id> -f refresh.sql
-- Every record is made through the database's own functions acting as the person who would make it.
\set ON_ERROR_STOP 1
begin;
select set_config('demo.reviewer', :'reviewer', true), set_config('demo.maya', :'maya', true), set_config('demo.karim', :'karim', true),
       set_config('demo.reception', :'reception', true) \g /dev/null
do $$
declare
  rv uuid := current_setting('demo.reviewer')::uuid; my uuid := current_setting('demo.maya')::uuid; kr uuid := current_setting('demo.karim')::uuid;
  rc uuid := current_setting('demo.reception')::uuid;
  tz constant text := 'Asia/Beirut';
  club uuid; d0 date; ct record; m uuid; l uuid; cl_m uuid; cl_k uuid; q jsonb; target text; added text[] := '{}'; pp uuid; s timestamptz;
  at_ constant timestamptz := now();
  function_time text;
begin
  target := coalesce(current_setting('courtbook.fixture_target', true), '');
  if not ((target = 'staging-reviewed' and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'refresh the demo club on staging'
           and to_regclass('staging_meta.applied') is not null)
          or (target = 'local-disposable' and current_database() like 'demo093%')) then
    raise exception 'refusing: demo-093 refreshes only a marked local scratch database, or staging through the reviewed workflow with Paul''s phrase';
  end if;
  select id into club from clubs where fixture_generation = 'dfx-093-demo.1-g1';
  if club is null then raise exception 'refusing: no demo club (run setup.sql first)'; end if;
  if not exists (select 1 from club_staff where club_id = club and profile_id = rv and role = 'owner') then raise exception 'refusing: the reviewer is not the demo club''s owner'; end if;
  select id into cl_m from coach_clients where coach_id = (select id from coaches where profile_id = rv) and profile_id = my;
  select id into cl_k from coach_clients where coach_id = (select id from coaches where profile_id = rv) and profile_id = kr;
  if cl_m is null or cl_k is null then raise exception 'refusing: the demo players are not linked to the reviewer''s coaching'; end if;
  d0 := (now() at time zone tz)::date;
  -- 1. the reviewer's own booking (the app's path: quote, then reserve)
  if not exists (select 1 from bookings where club_id = club and player_id = rv and status = 'confirmed' and start_at > now()) then
    select id into ct from courts where club_id = club and name = 'Padel 1';
    s := ((d0 + 1) + time '18:00') at time zone tz;
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', rv::text, true);
    q := reserve_quoted(ct.id, s, s + interval '90 minutes', gen_random_uuid(), booking_quote(ct.id, s, s + interval '90 minutes'));
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    added := added || 'reviewer booking'::text;
  end if;
  -- 2. a player's booking (Maya, squash)
  if not exists (select 1 from bookings where club_id = club and player_id = my and status = 'confirmed' and start_at > now()) then
    select id into ct from courts where club_id = club and name = 'Squash';
    s := ((d0 + 3) + time '17:00') at time zone tz;
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', my::text, true);
    q := reserve_quoted(ct.id, s, s + interval '60 minutes', gen_random_uuid(), booking_quote(ct.id, s, s + interval '60 minutes'));
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    added := added || 'player booking'::text;
  end if;
  -- 3. a walk-in at the desk (the receptionist; the customer's number is in Ofcom's drama range: no real person)
  if not exists (select 1 from bookings where club_id = club and source = 'staff' and status = 'confirmed' and start_at > now()) then
    select id into ct from courts where club_id = club and name = 'Tennis 1';
    s := ((d0 + 2) + time '19:00') at time zone tz;
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', rc::text, true);
    perform staff_book_req(club, ct.id, s, s + interval '60 minutes', 'Ziad (walk-in)', '+44 7700 900950', gen_random_uuid());
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    added := added || 'desk walk-in'::text;
  end if;
  -- 4. an open game (Karim), the reviewer asks to join and is accepted, one seat left; a conversation
  if not exists (select 1 from matches where club_id = club and organizer_id = kr and status = 'open' and start_at > now()) then
    s := ((d0 + 4) + time '20:00') at time zone tz;
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', kr::text, true);
    m := post_match(club, 'padel', s, s + interval '90 minutes', 3, 6, 3, 'Friendly doubles, all levels welcome (demo)', null, 'approval');
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', rv::text, true);
    perform join_match(m);
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', kr::text, true);
    perform decide_join(m, rv, true);
    insert into match_messages (match_id, profile_id, body) values (m, kr, 'Welcome! Court is booked for 20:00, see you there.');
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', rv::text, true);
    insert into match_messages (match_id, profile_id, body) values (m, rv, 'Great, I will bring new balls.');
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    added := added || 'open game and chat'::text;
  end if;
  -- 5. lessons (the reviewer as coach): Maya's tennis lesson, paid in advance; a padel group with Maya and Karim; a chat
  if not exists (select 1 from lessons where coach_id = (select id from coaches where profile_id = rv) and status <> 'cancelled' and lower(during) > now()) then
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', rv::text, true);
    l := create_lesson('individual', 'tennis', ((d0 + 2) + time '17:00') at time zone tz, 60, 1, club, null, null, array[cl_m], 30);
    select id into pp from lesson_participants where lesson_id = l and client_id = cl_m;
    perform set_lesson_payment(pp, 30, 'cash');
    l := create_lesson('group', 'padel', ((d0 + 5) + time '18:00') at time zone tz, 90, 4, club, null, null, array[cl_m, cl_k], 15);
    perform lesson_chat_send(l, 'Group padel this week: bring water, we start with volleys.');
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', my::text, true);
    perform lesson_chat_send(l, 'Thanks coach, see you there!');
    execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
    added := added || 'lessons and lesson chat'::text;
  end if;
  raise notice 'demo-093 refreshed (%): %', d0, case when cardinality(added) = 0 then 'already current' else array_to_string(added, ', ') end;
end $$;
commit;
