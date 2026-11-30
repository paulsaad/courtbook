-- 0102 RECOVERY (not a rollback). Needs Paul's separate approval; never run automatically; no workflow runs it.
--
-- Why there is no ordinary rollback: undoing 0102 would restore 0074's trigger, which copies chat-message text into
-- other players' notifications (and, through the email claim, into emails). That is the privacy defect 0102 removes,
-- so it is never a recovery target. The excerpts 0102 discarded are kept nowhere and cannot come back either.
--
-- Use only if 0102's functions misbehave after it is applied (for example, the trigger raises and players cannot post
-- in a game chat). It puts both functions into a QUIET state that is at least as private as 0102:
--   * match_message_notify: creates no chat notice at all. Chat keeps working; players read messages in the game page;
--     Activity simply gets no chat notices while this is in place. Other notification kinds are untouched.
--   * claim_notifications_to_email: never returns a chat notice (they stay unemailed); other kinds as before.
-- It changes no notification row, no report and no grant.
-- To return to normal once the cause is fixed: apply 0102's two function definitions again (0102 is idempotent; its
-- row rewrite finds nothing left to change), then run supabase/live/chat_0102_postcheck.sql.
-- Tested by supabase/tests/chat_privacy/notice.sh (section "recovery").

create or replace function match_message_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- 0102 recovery: no chat notice at all (never the message text)
  return new;
end $$;

create or replace function claim_notifications_to_email(p_limit int)
returns table (id uuid, email text, name text, body text, kind text, match_id uuid)
language sql security definer set search_path = public as $$
  with picked as (
    select n.id from notifications n join profiles p on p.id = n.profile_id
    where n.emailed_at is null and p.email_notifications and n.kind <> 'match_message'   -- 0102 recovery: chat notices are never emailed
      and (n.email_claimed_at is null or n.email_claimed_at < now() - interval '5 min')
    order by n.created_at limit least(p_limit, 50)
    for update of n skip locked
  ),
  claimed as (
    update notifications n set email_claimed_at = now() from picked where n.id = picked.id returning n.id
  )
  select n.id, u.email::text, p.name, n.body, n.kind, n.match_id
  from claimed c join notifications n on n.id = c.id join profiles p on p.id = n.profile_id join auth.users u on u.id = p.id
  where u.email is not null and n.kind <> 'match_message';
$$;
revoke execute on function claim_notifications_to_email(int) from public, anon, authenticated;
grant execute on function claim_notifications_to_email(int) to service_role;
