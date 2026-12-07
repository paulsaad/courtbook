-- PAYMENT UNCERTAINTY (Device Bravo): a fee-online hold whose payment was started and opened, then ended by CourtBook's
-- own timeout (unknown_timeout: the provider never said whether money was taken), then the hold ended. The app must say
-- "If you were charged ... refunded automatically: don't pay for it again", and must not start a second payment.
:as_db
select booking_id as u_book, payment_id as u_pay from hold_slot(p_club => 'de0000c2-0000-4000-8000-0000000000c2', p_court => 'de0002c2-0000-4000-8000-0000000000c2', p_start => pg_temp.t(3, '20:00'), p_end => pg_temp.t(3, '21:00'), p_token => 'de00f002-0000-4000-8000-00000000f002') \gset
select attempt_id as u_att from start_payment_attempt(:'u_pay', 'de00f102-0000-4000-8000-00000000f102') \gset
:back
:as_service
select open_payment_attempt(:'u_att', 'https://pay.invalid/device-session-u', 'device-session-u');
select record_attempt_result(:'u_att', 'unknown_timeout', null, null, null);
:back
update bookings set hold_expires_at = now() - interval '1 minute' where id = :'u_book';
:as_service
select expire_stale_holds('de0002c2-0000-4000-8000-0000000000c2');
:back
