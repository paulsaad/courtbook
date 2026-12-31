-- Undo 0115 (booking notices). One transaction (staging-db undo action, separate approval). Booking notices already
-- written stay as ordinary notices without a destination; nothing else changes.
drop trigger if exists bookings_notice_player on bookings;
drop trigger if exists platform_fault_notice_only on platform_fault_cancellations;
drop function if exists notify_booking_player();
drop function if exists platform_fault_notice_only();
drop function if exists mark_notices_read_for(uuid, uuid);
drop function if exists push_text_booking(uuid);
drop function if exists unread_notice_count();
drop function if exists record_notice_failure(text, text, text);
drop table if exists notice_failures;
drop index if exists notifications_booking_idx;
alter table notifications drop column if exists booking_id;
