-- 0102: chat-message text never goes into notifications or notification emails (H4, Paul's decision of 26 Nov).
-- Ported from PR #87 (reviewed draft, never applied) onto the 0.5.0 line; revalidated against 0001–0101 (neither
-- function below changed after 0074 / 0026).
--
-- Before: match_message_notify (0074) copied "<name>: <first 80 characters>" into each recipient's notification. The
-- website and the app showed it in Activity, and the email route would send it. Deleting or hiding the message did not
-- remove the copies.
-- After:
--   1. new chat notices say only "New message from <name>". The trigger is otherwise exactly 0074's: who is told,
--      hidden games, blocks, one unread notice per game (grouping);
--   2. the email claim never returns a chat notice's stored text, whatever the row holds (defence in depth; the website
--      also builds chat emails without the stored text);
--   3. every existing chat notice is rewritten to "New message from <name>". The stored text is discarded: deleted,
--      hidden, grouped and live messages alike. No matching against messages: every row of the kind is rewritten.
-- Unchanged, and checked inside this transaction (it fails, and changes nothing, otherwise): every other notification
-- row; the moderation evidence (reports and their snapshots: admin-only through the admin_* functions; no client role
-- can read the table). Also unchanged: the grants on both functions; push_text (0072), which never used the text.
--
-- Irreversible by design: the discarded excerpts are kept nowhere. There is no down migration. Restoring 0074's trigger
-- would bring the privacy defect back, so it is not a recovery option: see supabase/rollback/0102_recovery.sql.
-- Concurrency: 0102 first locks match_messages and notifications against writes (SHARE ROW EXCLUSIVE; reads go on),
-- with a 10-second lock timeout. A chat message already being written finishes first, so its old-trigger notice is
-- rewritten too; a new one waits and gets the new trigger. If the locks are not obtained in 10 s, 0102 fails and
-- changes nothing.
-- A chat notice counts as text-free ("safe") when it is "New message from <the sender's current name>", or starts
-- "New message from " and contains no ": ". Every old format (0025, 0072, 0074) is "<name>: <excerpt>" and contains
-- ": "; the second form keeps a notice safe after its sender changes name. The postcheck uses the same rule.
-- Checks: supabase/live/chat_0102_preflight.sql (before), chat_0102_postcheck.sql (after). Idempotent.

-- 0 no chat message and no notification is written while 0102 runs (bounded wait; reads are not blocked) --------
set local lock_timeout = '10s';
lock table match_messages in share row exclusive mode;
lock table notifications in share row exclusive mode;

-- the state this transaction must not change (reports are not locked: a report filed meanwhile is new, not changed)
create temp table h4_evidence on commit drop as select id, snapshot from reports;
create temp table h4_before on commit drop as
select (select coalesce(md5(string_agg(id::text || '|' || kind || '|' || profile_id::text || '|' || coalesce(match_id::text, '') || '|'
                                       || coalesce(actor_id::text, '') || '|' || coalesce(body, '') || '|' || coalesce(read_at::text, '')
                                       || '|' || coalesce(emailed_at::text, ''), ',' order by id)), 'none') || ' (' || count(*) || ')'
          from notifications where kind <> 'match_message') as others,
       (select count(*) from notifications where kind = 'match_message') as chat_rows;

-- 1 new chat notices: who wrote, never what -----------------------------------------------------------------------
create or replace function match_message_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; who text;
begin
  select coalesce(name, 'A player') into who from profiles where id = new.profile_id;
  for r in
    select m.organizer_id as pid from matches m where m.id = new.match_id
    union
    select mp.profile_id from match_players mp where mp.match_id = new.match_id and mp.status = 'accepted'
  loop
    if r.pid <> new.profile_id
       and not exists (select 1 from match_hidden h where h.profile_id = r.pid and h.match_id = new.match_id)
       and not exists (select 1 from player_blocks pb where pb.blocker_id = r.pid and pb.blocked_id = new.profile_id)
       and not exists (
         select 1 from notifications n where n.profile_id = r.pid and n.match_id = new.match_id and n.kind = 'match_message' and n.read_at is null
       ) then
      -- never the message text (H4): the notice says who wrote, the game page shows what
      insert into notifications (profile_id, kind, match_id, actor_id, body) values (r.pid, 'match_message', new.match_id, new.profile_id, 'New message from ' || who);
    end if;
  end loop;
  return new;
end $$;

-- 2 the email claim never returns a chat notice's stored text --------------------------------------------------
create or replace function claim_notifications_to_email(p_limit int)
returns table (id uuid, email text, name text, body text, kind text, match_id uuid)
language sql security definer set search_path = public as $$
  with picked as (
    select n.id from notifications n join profiles p on p.id = n.profile_id
    where n.emailed_at is null and p.email_notifications
      and (n.email_claimed_at is null or n.email_claimed_at < now() - interval '5 min')
    order by n.created_at limit least(p_limit, 50)
    for update of n skip locked
  ),
  claimed as (
    update notifications n set email_claimed_at = now() from picked where n.id = picked.id returning n.id
  )
  select n.id, u.email::text, p.name,
         case when n.kind = 'match_message'   -- a chat notice's stored text is never emailed (H4)
              then 'New message from ' || coalesce((select a.name from profiles a where a.id = n.actor_id), 'A player')
              else n.body end,
         n.kind, n.match_id
  from claimed c join notifications n on n.id = c.id join profiles p on p.id = n.profile_id join auth.users u on u.id = p.id
  where u.email is not null;
$$;
revoke execute on function claim_notifications_to_email(int) from public, anon, authenticated;
grant execute on function claim_notifications_to_email(int) to service_role;

-- 3 every existing chat notice, whatever it holds now -------------------------------------------------------------
update notifications n
   set body = 'New message from ' || coalesce((select a.name from profiles a where a.id = n.actor_id), 'A player')
 where n.kind = 'match_message'
   and not coalesce((n.body = 'New message from ' || coalesce((select a.name from profiles a where a.id = n.actor_id), 'A player')
        or (n.body like 'New message from %' and strpos(n.body, ': ') = 0)), false);

-- 4 nothing else changed, and no chat notice kept its text (else the whole transaction fails) -------------------------
do $$
declare b record; others text; changed int; left_text int; chat_rows int;
begin
  select * into b from h4_before;
  select coalesce(md5(string_agg(id::text || '|' || kind || '|' || profile_id::text || '|' || coalesce(match_id::text, '') || '|'
                                 || coalesce(actor_id::text, '') || '|' || coalesce(body, '') || '|' || coalesce(read_at::text, '')
                                 || '|' || coalesce(emailed_at::text, ''), ',' order by id)), 'none') || ' (' || count(*) || ')'
    into others from notifications where kind <> 'match_message';
  select count(*) into changed from h4_evidence e left join reports r on r.id = e.id
   where r.id is null or r.snapshot is distinct from e.snapshot;
  select count(*) into chat_rows from notifications where kind = 'match_message';
  select count(*) into left_text from notifications n where n.kind = 'match_message'
     and not coalesce((n.body = 'New message from ' || coalesce((select a.name from profiles a where a.id = n.actor_id), 'A player')
        or (n.body like 'New message from %' and strpos(n.body, ': ') = 0)), false);
  if others is distinct from b.others then raise exception '0102: a notification of another kind changed; nothing was applied'; end if;
  if changed <> 0 then raise exception '0102: moderation evidence changed; nothing was applied'; end if;
  if chat_rows <> b.chat_rows then raise exception '0102: the number of chat notices changed; nothing was applied'; end if;
  if left_text <> 0 then raise exception '0102: % chat notice(s) still hold text; nothing was applied', left_text; end if;
end $$;
