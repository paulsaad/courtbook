-- JOIN REQUESTS: Device Alpha organises an approval game (no court yet, 2 places); Device Bravo and Device Charlie have
-- asked to join and wait for Alpha's decision. post_match / join_match as each account.
:as_da
select post_match(p_club => 'de0000c1-0000-4000-8000-0000000000c1', p_sport => 'padel', p_start => pg_temp.t(6, '18:00'), p_end => pg_temp.t(6, '19:30'), p_level_min => null, p_level_max => null,
  p_players_needed => 2, p_note => 'Device approval game', p_booking => null, p_join_mode => 'approval', p_token => 'de00a101-0000-4000-8000-00000000a101') as j_game \gset
:back
:as_db
select join_match(:'j_game');
:back
:as_dc
select join_match(:'j_game');
:back
