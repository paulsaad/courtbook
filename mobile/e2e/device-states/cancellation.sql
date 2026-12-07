-- CANCELLATION (Device Alpha): one booking they may cancel (3 days ahead, outside the 6-hour cutoff), one they may not
-- (about 2 hours ahead, inside it), and one the club cancelled (by Device Staff), with its notice in the Bell.
:as_da
select booking_id as c_ok from book_at_desk(p_court => 'de0002c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(3, '20:00'), p_end => pg_temp.t(3, '21:00'), p_token => 'de00c001-0000-4000-8000-00000000c001') \gset
select booking_id as c_late from book_at_desk(p_court => 'de0001c1-0000-4000-8000-0000000000c1', p_start => pg_temp.h(2), p_end => pg_temp.h(2) + interval '1 hour', p_token => 'de00c002-0000-4000-8000-00000000c002') \gset
select booking_id as c_club from book_at_desk(p_court => 'de0002c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(5, '19:00'), p_end => pg_temp.t(5, '20:00'), p_token => 'de00c003-0000-4000-8000-00000000c003') \gset
:back
:as_ds
select club_cancel_booking(:'c_club', true);
:back
