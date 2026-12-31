-- NOTIFICATIONS (Device Bravo's Bell, unread): a booking confirmation (opens the booking), a club cancellation (opens
-- the booking), an accepted join request (opens the game) and a message (opens the conversation). Every notice is made
-- by the database's own triggers from the real actions; nothing is written into notifications directly.
:as_db
select booking_id as n_book from pg_temp.book(p_court => 'de0002c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(2, '20:00'), p_end => pg_temp.t(2, '21:00'), p_token => 'de00a301-0000-4000-8000-00000000a301') \gset
select booking_id as n_cxl from pg_temp.book(p_court => 'de0003c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(5, '10:00'), p_end => pg_temp.t(5, '11:00'), p_token => 'de00a302-0000-4000-8000-00000000a302') \gset
:back
:as_ds
select club_cancel_booking(:'n_cxl', true);
:back
:as_da
select post_match(p_club => 'de0000c1-0000-4000-8000-0000000000c1', p_sport => 'padel', p_start => pg_temp.t(8, '18:00'), p_end => pg_temp.t(8, '19:30'), p_level_min => null, p_level_max => null,
  p_players_needed => 1, p_note => 'Device notice game', p_booking => null, p_join_mode => 'approval', p_token => 'de00a303-0000-4000-8000-00000000a303') as n_game \gset
:back
:as_db
select join_match(:'n_game');
:back
:as_da
select decide_join(:'n_game', 'de00000b-0000-4000-8000-0000000000db', true);
insert into match_messages (match_id, profile_id, body) values (:'n_game', 'de00000a-0000-4000-8000-0000000000da', 'Device notice: see you there');
:back
