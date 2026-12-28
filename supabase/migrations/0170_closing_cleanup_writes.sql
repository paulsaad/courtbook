-- 0170 stage s16 (Main, 26 Dec; found while reviewing account locking for Paul's M5). DEFECT since 0160 (s12): a
-- player who is in an upcoming lesson, a coach with upcoming lessons, or anyone with an open lesson request could not
-- delete their account at all: neither close_my_account (immediate) nor request_account_deletion (the 24-hour route,
-- which is also the Apple Hide My Email fallback). Reproduced on a copy at s15: 'account_closed' / an error in
-- lesson_notify, and nothing was recorded.
--
-- Why: those two calls insert the caller's account_deletions row ('closing' / 'requested'); its AFTER triggers then run
-- the coaching clean-up in the SAME transaction, as the same user (coaching_on_closing -> coaching_withdraw, and
-- lesson_requests_on_account_event -> lesson_requests_close). The clean-up writes notices (the coach is told a participant
-- can't attend, players are told a lesson is cancelled). notifications carries the closed-account lockout (0086), which
-- refuses every write by a user whose deletion is open, and the row just inserted makes it open. So the clean-up of the
-- account's own deletion was refused by the account's own lockout, and the whole deletion rolled back.
--
-- Fix (the smallest that keeps the lockout): the lockout lets through writes made by that user's OWN closing clean-up
-- and nothing else. The two clean-up triggers mark the transaction with the subject's id (transaction-local setting,
-- set immediately before the clean-up and cleared immediately after); the lockout allows a write only while the mark
-- equals the caller. A client cannot set it: the API exposes no way to run set_config, and the mark is cleared before
-- the trigger returns. Writes by anyone else, and every later write by a locked account, are refused exactly as before.
-- No behaviour change otherwise: the same clean-up runs at the same moment ('requested' or 'closing'), with the same
-- notices. Workers (no signed-in user) were never affected.
-- No client function or grant changes. Undo: supabase/rollback/0170_down.sql.

create or replace function refuse_writes_by_closed_account() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if deletion_requested(auth.uid())
     and coalesce(current_setting('matchslot.closing_cleanup', true), '') is distinct from auth.uid()::text then
    raise exception 'account_closed';
  end if;
  return null;
end $$;
revoke all on function refuse_writes_by_closed_account() from public, anon, authenticated;

create or replace function coaching_on_closing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('requested', 'closing') and (tg_op = 'INSERT' or old.status not in ('requested', 'closing')) then
    perform set_config('matchslot.closing_cleanup', new.subject_id::text, true);
    perform coaching_withdraw(new.subject_id, true, true, 'account closing');
    perform set_config('matchslot.closing_cleanup', '', true);
  end if;
  return new;
end $$;
revoke all on function coaching_on_closing() from public, anon, authenticated;

create or replace function lesson_requests_on_account_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'account_deletions' then
    if new.status in ('requested', 'closing') then
      perform set_config('matchslot.closing_cleanup', new.subject_id::text, true);
      perform lesson_requests_close(new.subject_id);
      perform set_config('matchslot.closing_cleanup', '', true);
    end if;
  elsif tg_table_name = 'account_suspensions' then
    perform lesson_requests_close(new.profile_id);
  elsif tg_table_name = 'coaches' then
    if new.blocked_at is not null and old.blocked_at is null then perform lesson_requests_close(new.profile_id); end if;
  end if;
  return new;
end $$;
revoke all on function lesson_requests_on_account_event() from public, anon, authenticated;
