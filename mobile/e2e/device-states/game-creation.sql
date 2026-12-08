-- GAME CREATION (Device Alpha): a confirmed padel booking in 3 days with no game yet, ready for "Find players".
:as_da
select booking_id as g_book from pg_temp.book(p_court => 'de0001c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(3, '10:00'), p_end => pg_temp.t(3, '11:30'), p_token => 'de00a001-0000-4000-8000-00000000a001') \gset
:back
