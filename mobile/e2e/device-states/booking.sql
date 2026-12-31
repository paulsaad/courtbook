-- BOOKING (Device Alpha): an upcoming pay-at-club booking (in 2 days), one in about 3 hours, a past one, and one they
-- cancelled. Made through pg_temp.book (reserve_quoted with the server's quote, as the 0.8.0 app) / cancel_booking as Device Alpha.
:as_da
select booking_id as b_up from pg_temp.book(p_court => 'de0001c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(2, '18:00'), p_end => pg_temp.t(2, '19:30'), p_token => 'de00b001-0000-4000-8000-00000000b001') \gset
select booking_id as b_soon from pg_temp.book(p_court => 'de0002c1-0000-4000-8000-0000000000c1', p_start => pg_temp.h(3), p_end => pg_temp.h(3) + interval '1 hour', p_token => 'de00b002-0000-4000-8000-00000000b002') \gset
select booking_id as b_cxl from pg_temp.book(p_court => 'de0003c1-0000-4000-8000-0000000000c1', p_start => pg_temp.t(4, '10:00'), p_end => pg_temp.t(4, '11:00'), p_token => 'de00b004-0000-4000-8000-00000000b004') \gset
select cancel_booking(:'b_cxl', false);
:back
-- the past booking: the database never books the past, so the loader writes the record of one that happened
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd)
values ('de00b003-0000-4000-8000-00000000b003', 'de0000c1-0000-4000-8000-0000000000c1', 'de0001c1-0000-4000-8000-0000000000c1', 'de00000a-0000-4000-8000-0000000000da', pg_temp.t(-3, '18:00'), pg_temp.t(-3, '19:00'), 'confirmed', 'app', 30, 0) on conflict (id) do nothing;
