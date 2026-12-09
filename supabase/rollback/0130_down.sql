-- Undo 0130 (transaction-safe price acceptance): back to the previous migration. One transaction. Nothing is stored by
-- 0130 (five functions only), so nothing is lost. ORDER (corrected 9 Dec, F-UD1): KEEP the current website and app builds;
-- never roll the website back to a pre-M1 build: after 0126 (M1 restrict) the pre-M1 website must never be served again (its staff tools read the tables directly and lose bookings under 0126). After this undo the current website fails closed
-- (PGRST202 → "booking unavailable"); it never falls back to the unquoted functions. Never set
-- NEXT_PUBLIC_UNQUOTED_BOOKING=1 (it books without the accepted-price check).
drop function if exists reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb);
drop function if exists replay_result(booking_status);
drop function if exists quote_money_equal(jsonb, jsonb);
drop function if exists booking_recorded_quote(uuid);
drop function if exists booking_quote(uuid, timestamptz, timestamptz);
