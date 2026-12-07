-- ACCOUNT SWITCHING: Device Charlie has exactly one booking of their own (Device Tennis, in 2 days), so signing out of
-- Alpha or Bravo and into Charlie must show only this one: nothing of the previous account (bookings, Bell, messages).
:as_dc
select booking_id as s_book from book_at_desk(p_court => 'de0003c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(2, '09:00'), p_end => pg_temp.t(2, '10:00'), p_token => 'de00a401-0000-4000-8000-00000000a401') \gset
:back
