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
--   3. every chat notice not written by a text-free path is rewritten to "New message from <the sender's current name>".
--      On the first application that is EVERY existing chat notice, whatever its wording: deleted, hidden, grouped and
--      live messages alike. Nothing is matched against the stored text or the sender's name.
--
-- Provenance, not content: notifications.text_free (new; default false) is true only on chat notices written by 0102's
-- trigger or rewritten here. Clients cannot set it: they cannot insert notifications, and may update only read_at
-- (0069). A stored text, or a name chosen to look like one ("New message from Sam" writing "door code 1234", then
-- renaming to "Sam: door code 1234"), cannot make an old notice pass for a rewritten one; a rewritten notice stays
-- valid after any later rename ("Ali: Coach" renamed "Ali"). The postcheck counts chat notices without the mark.
--
-- Concurrency: 0102 first locks match_messages against writes (SHARE ROW EXCLUSIVE; reads go on) and notifications
-- exclusively (ACCESS EXCLUSIVE: it adds a column). Both locks are held until 0102 COMMITS: for that whole time, reading
-- or writing notifications and posting chat messages wait. lock_timeout (10 s) bounds only the wait to ACQUIRE the
-- locks (if they are not obtained in 10 s, 0102 fails and changes nothing), not how long they are held. A chat message
-- already being written finishes first, so its old-trigger notice is rewritten too; a new one waits and gets the new
-- trigger. How long they are held grows with the number of notifications: measured under load (volume.sh), 50k took
-- 0.44 s and 500k 5.2 s; the preflight (F9) stops above 100k.
--
-- Unchanged, and checked inside this transaction (it fails, and changes nothing, otherwise): every other notification
-- row; the number of chat notices; every existing report and its snapshot (moderation evidence, admin-only). Also
-- unchanged: the grants on both functions; push_text (0072), which never used the text.
--
-- Irreversible by design: the discarded excerpts are kept nowhere. There is no down migration. Restoring 0074's trigger
-- would bring the privacy defect back, so it is not a recovery option: see supabase/rollback/0102_recovery.sql.
-- Checks: supabase/live/chat_0102_preflight.sql (before), chat_0102_postcheck.sql (after). Safe to apply again: it
-- then rewrites only chat notices without the mark (none, normally).

-- 0 no chat message and no notification is written while 0102 runs (bounded wait) ------------------------------
set local lock_timeout = '10s';
lock table match_messages in share row exclusive mode;
lock table notifications in access exclusive mode;

-- the state this transaction must not change (reports are not locked: a report filed meanwhile is new, not changed)
create temp table h4_evidence on commit drop as select id, snapshot from reports;
create temp table h4_before on commit drop as
select (select coalesce(md5(string_agg(id::text || '|' || kind || '|' || profile_id::text || '|' || coalesce(match_id::text, '') || '|'
                                       || coalesce(actor_id::text, '') || '|' || coalesce(body, '') || '|' || coalesce(read_at::text, '')
                                       || '|' || coalesce(emailed_at::text, ''), ',' order by id)), 'none') || ' (' || count(*) || ')'
          from notifications where kind <> 'match_message') as others,
       (select count(*) from notifications where kind = 'match_message') as chat_rows;

-- 1 the provenance mark -------------------------------------------------------------------------------------------
alter table notifications add column if not exists text_free boolean not null default false;
comment on column notifications.text_free is
  'true only on chat notices written by a path that never copies chat text (0102''s trigger and rewrite); clients cannot set it';

-- 2 new chat notices: who wrote, never what -----------------------------------------------------------------------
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
      insert into notifications (profile_id, kind, match_id, actor_id, body, text_free)
      values (r.pid, 'match_message', new.match_id, new.profile_id, 'New message from ' || who, true);
    end if;
  end loop;
  return new;
end $$;

-- 3 the email claim never returns a chat notice's stored text --------------------------------------------------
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

-- 4 every chat notice without the mark, whatever it holds (first application: all of them) ---------------------
update notifications n
   set body = 'New message from ' || coalesce((select a.name from profiles a where a.id = n.actor_id), 'A player'),
       text_free = true
 where n.kind = 'match_message'
   and not n.text_free;

-- 5 nothing else changed, and every chat notice now carries the mark (else the whole transaction fails) -----------
do $$
declare b record; others text; changed int; unmarked int; chat_rows int;
begin
  select * into b from h4_before;
  select coalesce(md5(string_agg(id::text || '|' || kind || '|' || profile_id::text || '|' || coalesce(match_id::text, '') || '|'
                                 || coalesce(actor_id::text, '') || '|' || coalesce(body, '') || '|' || coalesce(read_at::text, '')
                                 || '|' || coalesce(emailed_at::text, ''), ',' order by id)), 'none') || ' (' || count(*) || ')'
    into others from notifications where kind <> 'match_message';
  select count(*) into changed from h4_evidence e left join reports r on r.id = e.id
   where r.id is null or r.snapshot is distinct from e.snapshot;
  select count(*) into chat_rows from notifications where kind = 'match_message';
  select count(*) into unmarked from notifications where kind = 'match_message' and not text_free;
  if others is distinct from b.others then raise exception '0102: a notification of another kind changed; nothing was applied'; end if;
  if changed <> 0 then raise exception '0102: moderation evidence changed; nothing was applied'; end if;
  if chat_rows <> b.chat_rows then raise exception '0102: the number of chat notices changed; nothing was applied'; end if;
  if unmarked <> 0 then raise exception '0102: % chat notice(s) were not rewritten; nothing was applied', unmarked; end if;
end $$;
