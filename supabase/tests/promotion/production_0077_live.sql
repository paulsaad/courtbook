-- LOCAL ONLY. The two rows in which production's 0077 differs from the files (CourtBook native app plan, 14 Nov 2026, accepted;
-- read again on 30 Dec): these trigger functions were created there after 0036 stopped default grants. PostgreSQL never
-- checks EXECUTE when a trigger fires, and the internal-helper migrations take the same right away everywhere later.
revoke execute on function price_rules_no_overlap() from authenticated;
revoke execute on function sync_match_with_booking() from authenticated;
