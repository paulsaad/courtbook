-- MatchSlot 0.8.0 candidate 9: the "Database" column of Aux's DEVICE-ACCEPTANCE-CAMPAIGN-C9.md (app/080-p0j), as
-- read-only queries for Main (10 Dec night). Staging schema 0135; fixture dfx-080-c9.1 (fx/080-device-fixtures-c9
-- 2af15931). Nothing here writes: the whole file runs inside one READ ONLY transaction that is rolled back.
-- Not run yet: running it on staging needs Paul's go (read only, staging-db environment approval).
--
-- :since is the session's start time as Paul reports it (UTC, timestamptz), e.g. psql -v since="'2026-12-11 09:00Z'".
-- Fixture accounts: Alpha de00000a-…-da, Bravo de00000b-…-db, Charlie de00000c-…-dc, Staff de00000d-…-dd,
-- Admin de00000e-…-de. Clubs: Device Desk Club de0000c1-…-c1 (at_desk), Device Fee Club de0000c2-…-c2 (fee_online).
begin transaction read only;
set local statement_timeout = '30s';

\echo '== B4–B7 (own tester account, demo club; doors still OPEN): the tester''s bookings and games since :since'
select b.id, b.start_at, b.status, b.price_usd, b.source, b.created_at, b.cancelled_at
  from bookings b join profiles p on p.id = b.player_id
 where p.id in (select id from auth.users where email = 'paul.tester@courtbook.test') and b.created_at >= :since
 order by b.created_at;
select m.id, m.status, m.booking_id, m.created_at, m.closed_at
  from matches m where m.organizer_id in (select id from auth.users where email = 'paul.tester@courtbook.test') and m.created_at >= :since;

\echo '== S2.4 Device Fee Club: no booking and no payment by any fixture account'
select count(*) as fee_club_bookings from bookings where club_id = 'de0000c2-0000-4000-8000-0000000000c2' and created_at >= :since;
select count(*) as fixture_payments from payments where profile_id::text like 'de00000_-0000-4000-8000-0000000000d_' and created_at >= :since;

\echo '== S3 / S4 / S5 Device Desk Club bookings created since :since (one row per tap; S3.1 $30, S3.5 $35; S4.2 exactly one at tomorrow 12:00 Court 2)'
select b.id, k.name as court, b.start_at at time zone 'Asia/Beirut' as local_start, b.status, b.price_usd,
       case b.player_id when 'de00000a-0000-4000-8000-0000000000da' then 'Alpha' when 'de00000b-0000-4000-8000-0000000000db' then 'Bravo'
                        when 'de00000c-0000-4000-8000-0000000000dc' then 'Charlie' else b.player_id::text end as player,
       b.client_token, b.created_at
  from bookings b join courts k on k.id = b.court_id
 where b.club_id = 'de0000c1-0000-4000-8000-0000000000c1' and b.created_at >= :since
 order by b.created_at;
\echo '-- never two live bookings of one court and time (must return no row)'
select court_id, start_at, count(*) from bookings
 where club_id = 'de0000c1-0000-4000-8000-0000000000c1' and status in ('confirmed', 'pending')
 group by 1, 2 having count(*) > 1;
\echo '-- never two bookings from one reservation token (must return no row)'
select client_token, count(*) from bookings where client_token is not null and club_id = 'de0000c1-0000-4000-8000-0000000000c1'
 group by 1 having count(*) > 1;

\echo '== S7 cancellations since :since (S7.1 by Alpha; S7.4 by the club: a booking_cancelled notice to Alpha)'
select b.id, b.start_at at time zone 'Asia/Beirut' as local_start, b.status, b.cancelled_at,
       exists (select 1 from notifications n where n.booking_id = b.id and n.kind = 'booking_cancelled' and n.profile_id = b.player_id) as notice
  from bookings b where b.club_id = 'de0000c1-0000-4000-8000-0000000000c1' and b.cancelled_at >= :since order by b.cancelled_at;

\echo '== S8 games and their players (S8.1 Bravo pending → S8.2 accepted; S8.3 Charlie gone; S8.5 exactly one accepted on "Device last place"; S8.6 no request after the pause)'
select m.note, m.status, m.join_mode, m.players_needed,
       (select string_agg(case mp.profile_id when 'de00000a-0000-4000-8000-0000000000da' then 'Alpha' when 'de00000b-0000-4000-8000-0000000000db' then 'Bravo'
                          when 'de00000c-0000-4000-8000-0000000000dc' then 'Charlie' else mp.profile_id::text end || ':' || mp.status
                          || ':' || to_char(mp.joined_at at time zone 'UTC', 'HH24:MI:SS'), ', ' order by mp.joined_at)
          from match_players mp where mp.match_id = m.id) as players
  from matches m where m.club_id in ('de0000c1-0000-4000-8000-0000000000c1', 'de0000c2-0000-4000-8000-0000000000c2')
 order by m.created_at;

\echo '== S9 / S10 chat messages since :since (S9.3 "offline S9.3" exactly once; S10.3/4/6 once each)'
select m.note as game, x.body, count(*) as copies, min(x.created_at) as first_at
  from match_messages x join matches m on m.id = x.match_id
 where x.created_at >= :since and x.profile_id::text like 'de00000_-0000-4000-8000-0000000000d_'
 group by 1, 2 order by 4;

\echo '== S11.1 Alpha''s name; S11.2 no photo row for any fixture account'
select name from profiles where id = 'de00000a-0000-4000-8000-0000000000da';
select count(*) as fixture_photos from player_photos where profile_id::text like 'de00000_-0000-4000-8000-0000000000d_';

\echo '== S11.3 the links Main gives (Bravo opens them; they must show "Not available")'
select 'matchslot-staging://booking/' || b.id as alpha_booking_link from bookings b
 where b.player_id = 'de00000a-0000-4000-8000-0000000000da' and b.status = 'confirmed' and b.start_at > now() order by b.start_at limit 1;
select 'matchslot-staging://game/' || m.id as private_game_link from matches m
 where m.note = 'Device private game' and m.club_id = 'de0000c1-0000-4000-8000-0000000000c1';

\echo '== S13.4 no push device for any fixture account (must be 0)'
select count(*) as fixture_push_devices from push_devices where profile_id::text like 'de00000_-0000-4000-8000-0000000000d_';

\echo '== every session: nothing of the fixtures touches a real row (must be 0 in each)'
select count(*) as real_players_in_fixture_games from match_players mp join matches m on m.id = mp.match_id
 where m.club_id::text like 'de0000c_-%' and mp.profile_id::text not like 'de00000_-0000-4000-8000-0000000000d_';
select count(*) as fixture_players_on_real_courts from bookings b
 where b.player_id::text like 'de00000_-0000-4000-8000-0000000000d_' and b.club_id::text not like 'de0000c_-%';

rollback;
