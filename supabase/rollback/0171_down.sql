-- Reverse of 0171 (stage s16, Main 26 Dec): the coach-approval rule for lessons and for adding participants is removed
-- (triggers and their functions). Run only on Paul's decision, as a reviewed forward step. Tested: 0170 -> 0171 -> this
-- -> schema fingerprint equals 0170's (rollback_s16.sh).
drop trigger if exists lessons_place_valid_coach on public.lessons;
drop trigger if exists lesson_participants_place_coach on public.lesson_participants;
drop function if exists public.lesson_place_coach_approved();
drop function if exists public.lesson_participant_coach_approved();
