-- Undo 0112: LOCAL DEVELOPMENT AND REHEARSAL ONLY. Never in a shared environment: there, pause capture instead
-- (supabase/recovery/0112_pause_capture.sql), which keeps due revocations and the 72-hour expiry running.
-- Refuses unless the session states it is local development:
--   set matchslot.undo_0112 = 'local-development-drops-apple-tokens';
-- Refuses while any token's revocation is due or pending:
-- those tokens must be revoked (or expire) first, otherwise people who deleted their account keep MatchSlot in their
-- Apple ID with no way for us to remove it. Stored tokens of live accounts are dropped (captured again at the next
-- Apple sign-in on iOS once 0112 is reapplied).
do $$
begin
  if coalesce(current_setting('matchslot.undo_0112', true), '') <> 'local-development-drops-apple-tokens' then
    raise exception 'refusing: 0112_down is for local development only (set matchslot.undo_0112 = ''local-development-drops-apple-tokens''); in a shared environment pause capture instead (supabase/recovery/0112_pause_capture.sql)';
  end if;
  if to_regclass('public.apple_tokens') is not null and exists (select 1 from apple_tokens where revoke_after is not null) then
    raise exception 'refusing: Apple token revocations are still due; run the retry job until none remain';
  end if;
end $$;
drop trigger if exists apple_token_on_closure on account_deletions;
drop function if exists apple_token_on_closure();
drop function if exists apple_token_store(uuid, text, bytea, bytea, text);
drop function if exists apple_token_begin_revocation(uuid);
drop function if exists apple_token_claim(uuid, int);
drop function if exists apple_token_result(uuid, text, text);
drop function if exists apple_token_expire();
drop function if exists apple_token_forget(uuid, text);
drop function if exists apple_token_pending(uuid);
drop table if exists apple_tokens;
