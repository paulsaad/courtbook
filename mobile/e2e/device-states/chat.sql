-- CHAT: an open game by Device Alpha that Device Bravo joined, with 24 messages alternating between them (Bravo's last
-- messages unread by Alpha and the other way round, as the database counts them). Inserted as each sender, under RLS.
:as_da
select post_match(p_club => 'de0000c1-0000-4000-8000-0000000000c1', p_sport => 'tennis', p_start => pg_temp.t(7, '18:00'), p_end => pg_temp.t(7, '19:30'), p_level_min => null, p_level_max => null,
  p_players_needed => 1, p_note => 'Device chat game', p_booking => null, p_join_mode => 'open', p_token => 'de00a201-0000-4000-8000-00000000a201') as m_game \gset
:back
:as_db
select join_match(:'m_game');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 01');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 02');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 03');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 04');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 05');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 06');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 07');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 08');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 09');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 10');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 11');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 12');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 13');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 14');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 15');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 16');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 17');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 18');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 19');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 20');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 21');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 22');
:back
:as_da
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000a-0000-4000-8000-0000000000da', 'Device message 23');
:back
:as_db
insert into match_messages (match_id, profile_id, body) values (:'m_game', 'de00000b-0000-4000-8000-0000000000db', 'Device message 24');
:back
