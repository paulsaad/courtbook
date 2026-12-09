-- Matchmaking starting states (device sessions M1–M4). Every row is made by the database's own functions acting as a
-- synthetic account, as the app would. Times are relative to loading (Beirut).
--   full     Alpha organises an open padel game for 1 more player; Charlie took the place → Full
--   private  Alpha organises an approval game; Charlie accepted; Alpha then closed it → Private (Bravo must not see it)
--   last     Charlie organises an open padel game for 1 more player, nobody in yet: Alpha (A17) and Bravo (iPhone)
--            try to join at the same moment during the session; exactly one gets the place
--   linked   Alpha's own booking with an approval game on it for 3 more players: cancelling the booking pauses joins
:as_da
select post_match(p_club => 'de0000c1-0000-4000-8000-0000000000c1', p_sport => 'padel', p_start => pg_temp.t(9, '18:00'), p_end => pg_temp.t(9, '19:30'), p_level_min => null, p_level_max => null,
  p_players_needed => 1, p_note => 'Device full game', p_booking => null, p_join_mode => 'open', p_token => 'de00a501-0000-4000-8000-00000000a501') as mm_full \gset
select post_match(p_club => 'de0000c1-0000-4000-8000-0000000000c1', p_sport => 'padel', p_start => pg_temp.t(9, '20:00'), p_end => pg_temp.t(9, '21:30'), p_level_min => null, p_level_max => null,
  p_players_needed => 2, p_note => 'Device private game', p_booking => null, p_join_mode => 'approval', p_token => 'de00a502-0000-4000-8000-00000000a502') as mm_private \gset
:back
:as_dc
select join_match(:'mm_full');
select join_match(:'mm_private');
:back
:as_da
select decide_join(:'mm_private', 'de00000c-0000-4000-8000-0000000000dc', true);
select set_match_status(:'mm_private', 'closed');
:back
:as_dc
select post_match(p_club => 'de0000c1-0000-4000-8000-0000000000c1', p_sport => 'padel', p_start => pg_temp.t(10, '18:00'), p_end => pg_temp.t(10, '19:30'), p_level_min => null, p_level_max => null,
  p_players_needed => 1, p_note => 'Device last place', p_booking => null, p_join_mode => 'open', p_token => 'de00a503-0000-4000-8000-00000000a503') as mm_last \gset
:back
:as_da
select booking_id as mm_book from pg_temp.book(p_court => 'de0002c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(4, '17:00'), p_end => pg_temp.t(4, '18:30'), p_token => 'de00a510-0000-4000-8000-00000000a510') \gset
select post_match(p_club => 'de0000c1-0000-4000-8000-0000000000c1', p_sport => 'padel', p_start => pg_temp.t(4, '17:00'), p_end => pg_temp.t(4, '18:30'), p_level_min => null, p_level_max => null,
  p_players_needed => 3, p_note => 'Device linked game', p_booking => :'mm_book', p_join_mode => 'approval', p_token => 'de00a504-0000-4000-8000-00000000a504') as mm_linked \gset
:back
