-- 0136 (draft, 8 Dec; local only, applied nowhere remote): legacy booking clients — RESTRICT step (campaign WS3).
-- After 0133 (expand) and the reviewed switch (app_settings 'legacy_booking' = 'refused'), the public hold_slot and
-- book_at_desk doors close for good: legacy_booking_allowed() is false whatever any setting says, so a direct call
-- answers 'update_required' and books nothing. Accepted-price booking (reserve_quoted) is unaffected; so are staff
-- walk-ins, cancellations and reads. The functions keep their names and signatures so an old client gets a named
-- refusal, never "function not found".
-- Preconditions (checked by the release gate, not here): the switch has been on in this environment and its
-- acceptance passed; no supported client calls hold_slot or book_at_desk (website B and app 0.8.0 use reserve_quoted).
create or replace function legacy_booking_allowed() returns boolean
language sql immutable set search_path = public as $$ select false $$;
revoke all on function legacy_booking_allowed() from public, anon, authenticated;
delete from app_settings where key = 'legacy_booking';
