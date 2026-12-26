-- Reverse of 0172 (stage s17, Main 26 Dec): the open-club rule for lessons and lesson requests is removed (triggers and
-- their function). Lessons already created stay as they are. Run only on Paul's decision, as a reviewed forward step
-- (staging-db applies no undo by itself). Tested: 0171 -> 0172 -> this -> schema fingerprint equals 0171's (rollback_s17.sh).
drop trigger if exists lessons_place_open on public.lessons;
drop trigger if exists lesson_requests_place_open on public.lesson_requests;
drop function if exists public.lesson_place_must_be_open();
