-- Undo 0130 (transaction-safe price acceptance): back to the previous migration. One transaction. Nothing is stored by
-- 0130 (five functions only), so nothing is lost. ORDER: roll the website (and any app build) that calls reserve_quoted back
-- FIRST; a website still calling it after this undo fails closed (PGRST202 → "booking unavailable"), it does not fall
-- back to the unquoted functions unless NEXT_PUBLIC_UNQUOTED_BOOKING=1 is set deliberately.
drop function if exists reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb);
drop function if exists replay_result(booking_status);
drop function if exists quote_money_equal(jsonb, jsonb);
drop function if exists booking_recorded_quote(uuid);
drop function if exists booking_quote(uuid, timestamptz, timestamptz);
