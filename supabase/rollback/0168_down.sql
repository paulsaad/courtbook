-- Reverse of 0168 (stage s15, Main 26 Dec): the deletion trigger on match_messages and its function are dropped. Chat
-- notices that 0168 already anonymised stay anonymised (no author is written back: that would re-expose it). Run only
-- on Paul's decision, as a reviewed forward step. Tested: 0167 -> 0168 -> this -> schema fingerprint equals 0167's
-- (rollback_s15.sh).
drop trigger if exists match_messages_deleted_notices on public.match_messages;
drop function if exists public.match_message_deleted_notices();
