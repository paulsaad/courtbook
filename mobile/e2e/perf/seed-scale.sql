-- WS13 (overnight 7→8 Dec): variety on top of seed-perf.sql's N identical perf clubs, so the scale run checks real
-- shapes, not N copies. LOCAL test database only. Day D = the Beirut day two days ahead (the journey's date).
-- D is the BEIRUT date (not current_date, which is UTC: between 22:00 and 24:00 UTC they differ; found at 00:58 Beirut).
\set ON_ERROR_STOP 1
set session_replication_role = replica;   -- seeded rows, not app actions (constraints still apply)
-- every 10th club fully booked on D (all courts, 08:00–23:00)
insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd)
select ct.club_id, ct.id, 'f0000000-0000-4000-8000-0000000000f0',
       (((now() at time zone 'Asia/Beirut')::date + 2) + time '08:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 2) + time '23:00') at time zone 'Asia/Beirut',
       'confirmed', 'app', 25, 0
  from courts ct join clubs c on c.id = ct.club_id
 where c.slug like 'perf-club-%' and (substr(c.slug, 11)::int % 10) = 0;
-- every 10th + 1: partially booked (padel courts until 20:00)
insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd)
select ct.club_id, ct.id, 'f0000000-0000-4000-8000-0000000000f0',
       (((now() at time zone 'Asia/Beirut')::date + 2) + time '08:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 2) + time '20:00') at time zone 'Asia/Beirut',
       'confirmed', 'app', 25, 0
  from courts ct join clubs c on c.id = ct.club_id
 where c.slug like 'perf-club-%' and (substr(c.slug, 11)::int % 10) = 1 and ct.sport = 'padel';
set session_replication_role = origin;
-- every 10th + 2: different opening hours; + 3: a different price; + 4: tennis only; every 50th + 7: unpublished
update clubs set open_time = '16:00', close_time = '22:00' where slug like 'perf-club-%' and (substr(slug, 11)::int % 10) = 2;
update price_rules set price_usd = 40 where label = 'All day' and club_id in (select id from clubs where slug like 'perf-club-%' and (substr(slug, 11)::int % 10) = 3);
update courts set active = false where sport <> 'tennis' and club_id in (select id from clubs where slug like 'perf-club-%' and (substr(slug, 11)::int % 10) = 4);
update clubs set active = false where slug like 'perf-club-%' and (substr(slug, 11)::int % 50) = 7;
