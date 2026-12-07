-- PAYMENT (Device Alpha): a fee-online hold with the $2.00 fee still to pay, no attempt yet. hold_slot as Device Alpha.
-- The hold is then lengthened to 30 minutes from loading (the club's own is 10) so a tester can reach the Pay screen:
-- load just before the test.
:as_da
select booking_id as p_book from hold_slot(p_club => 'de0000c2-0000-4000-8000-0000000000c2', p_court => 'de0001c2-0000-4000-8000-0000000000c2', p_start => pg_temp.t(3, '18:00'), p_end => pg_temp.t(3, '19:00'), p_token => 'de00f001-0000-4000-8000-00000000f001') \gset
:back
update bookings set hold_expires_at = now() + interval '30 minutes' where id = :'p_book';
