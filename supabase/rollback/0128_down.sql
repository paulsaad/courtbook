-- Undo 0128 (desk walk-in request ids): back to 0127. One transaction.
-- ORDER: roll the website back FIRST. A website with #325 meeting a database without 0128 refuses walk-ins
-- (desk_update_required) unless NEXT_PUBLIC_DESK_LEGACY_BOOKING=1, which books without duplicate protection.
-- Lost: the request ledger (which account asked what, and the booking it made, for at most 7 days). No booking changes:
-- the bookings 0128 recorded stay as they are. After the undo, a retry of a submission made before it can book again
-- (the protection is gone), so undo only with the website rolled back and no desk mid-way through a walk-in.
drop function if exists desk_withdraw_request(uuid, uuid);
drop function if exists desk_request_outcome(uuid, uuid);
drop function if exists staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid);
drop function if exists staff_book_payload(uuid, timestamptz, timestamptz, text, text);
drop table if exists staff_book_requests;
