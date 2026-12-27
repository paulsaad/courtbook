-- Reverse of 0169 (stage s15 final hardening): nothing to undo. 0169 only restates 0168's revoke of
-- match_message_deleted_notices() and checks the stage; the schema is the same before and after (rollback_s15.sh).
select 1;
