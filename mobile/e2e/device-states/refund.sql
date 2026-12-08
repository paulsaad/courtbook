-- REFUND (Device Charlie): the same as payment-uncertain, then the provider reports the payment after all (late): the
-- fee is owed back (refund_due). Plus a second one whose refund was completed (refunded).
:as_dc
select booking_id as r_book, payment_id as r_pay from pg_temp.book(p_court => 'de0001c2-0000-4000-8000-0000000000c2', p_start => pg_temp.t(4, '18:00'), p_end => pg_temp.t(4, '19:00'), p_token => 'de00f003-0000-4000-8000-00000000f003') \gset
select attempt_id as r_att from start_payment_attempt(:'r_pay', 'de00f103-0000-4000-8000-00000000f103') \gset
:back
:as_service
select open_payment_attempt(:'r_att', 'https://pay.invalid/device-session-r', 'device-session-r');
select record_attempt_result(:'r_att', 'unknown_timeout', null, null, null);
:back
update bookings set hold_expires_at = now() - interval '1 minute' where id = :'r_book';
-- 0134: expiry is the database's own (no client role may call it): run as the loader, then back to the service role
select expire_stale_holds('de0001c2-0000-4000-8000-0000000000c2');
:as_service
select record_attempt_result(:'r_att', 'succeeded', 'device-late-ref-r', 2.00, 'USD');
:back
:as_dc
select booking_id as r2_book, payment_id as r2_pay from pg_temp.book(p_court => 'de0002c2-0000-4000-8000-0000000000c2', p_start => pg_temp.t(4, '20:00'), p_end => pg_temp.t(4, '21:00'), p_token => 'de00f004-0000-4000-8000-00000000f004') \gset
select attempt_id as r2_att from start_payment_attempt(:'r2_pay', 'de00f104-0000-4000-8000-00000000f104') \gset
:back
:as_service
select open_payment_attempt(:'r2_att', 'https://pay.invalid/device-session-r2', 'device-session-r2');
select record_attempt_result(:'r2_att', 'unknown_timeout', null, null, null);
:back
update bookings set hold_expires_at = now() - interval '1 minute' where id = :'r2_book';
-- 0134: expiry is the database's own (no client role may call it): run as the loader, then back to the service role
select expire_stale_holds('de0002c2-0000-4000-8000-0000000000c2');
:as_service
select record_attempt_result(:'r2_att', 'succeeded', 'device-late-ref-r2', 2.00, 'USD');
:back
-- the completed refund: recorded as the website's admin page does (Device Admin; a synthetic reference)
select id as r2_charge from fee_charges where payment_id = :'r2_pay' and disposition = 'refund_due' \gset
:as_de
select complete_fee_refund(:'r2_charge', 2.00, 'provider_portal', 'device-refund-r2');
:back
