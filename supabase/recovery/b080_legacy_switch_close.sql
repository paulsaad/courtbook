-- The legacy booking SWITCH (docs/release/LEGACY-BOOKING-0133.md): closes hold_slot / book_at_desk to clients.
-- Run only by the reviewed workflow step, with its own phrase, between b080_switch_preflight and _postcheck.
update app_settings set value = 'refused' where key = 'legacy_booking' and value = 'allowed';
