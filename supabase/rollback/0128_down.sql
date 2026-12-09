-- Undo 0128 (desk walk-in request ids): back to 0127. One transaction.
-- ORDER (corrected 9 Dec, F-UD1): KEEP the current, M1-switched website; never roll it back to a pre-M1 build: after 0126 (M1 restrict) the pre-M1 website must never be served again (its staff tools read the tables directly and lose bookings under 0126).
-- With this undo the current website refuses walk-ins (desk_update_required, nothing booked) until 0128 is applied again or
-- a forward fix lands. Never set NEXT_PUBLIC_DESK_LEGACY_BOOKING=1: it books without duplicate protection.
-- Lost: the request ledger (which account asked what, and the booking it made, for at most 7 days). No booking changes:
-- the bookings 0128 recorded stay as they are. After the undo, a retry of a submission made before it can book again
-- (the protection is gone, which is why the website refuses walk-ins meanwhile), so undo only with no desk mid-way
-- through a walk-in.
drop function if exists desk_withdraw_request(uuid, uuid);
drop function if exists desk_request_outcome(uuid, uuid);
drop function if exists staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid);
drop function if exists staff_book_payload(uuid, timestamptz, timestamptz, text, text);
drop table if exists staff_book_requests;
