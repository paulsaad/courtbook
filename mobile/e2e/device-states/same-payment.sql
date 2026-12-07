-- SAME PAYMENT, HOLD STILL LIVE (Device Charlie; session C-2, C-4, C-5): a fee-online hold whose first attempt was opened
-- and then ended by CourtBook's own timeout before the provider answered, while the hold is STILL live (30 minutes).
-- The app must show "Checking your earlier payment" with Check only, never Pay, also after a restart or reinstall (the
-- state is the server's); a new FEE hold elsewhere is refused (Main's 0132 rule P); a pay-at-club booking is not.
:as_dc
select booking_id as s_book, payment_id as s_pay from pg_temp.book(p_court => 'de0002c2-0000-4000-8000-0000000000c2', p_start => pg_temp.t(4, '20:00'), p_end => pg_temp.t(4, '21:00'), p_token => 'de00f005-0000-4000-8000-00000000f005') \gset
select attempt_id as s_att from start_payment_attempt(:'s_pay', 'de00f105-0000-4000-8000-00000000f105') \gset
:back
:as_service
select open_payment_attempt(:'s_att', 'https://pay.invalid/device-session-s', 'device-session-s');
select record_attempt_result(:'s_att', 'unknown_timeout', null, null, null);
:back
-- held long enough for the session (the attempt keeps the deadline it was started under; only the hold is lengthened)
update bookings set hold_expires_at = now() + interval '30 minutes' where id = :'s_book';
