-- 0168 stage s15 (numbered 26 Dec from draft 0176; Paul: "prepare 0171, 0174 and 0176 for staging"). Applies after 0171 + 0174. Deleted-message privacy,
-- the last indirect path (Paul's brief: "the deleted message must not expose its author through indirect paths").
-- A chat message writes each recipient one grouped notice (0102): kind 'match_message', actor_id = the sender, body
-- "New message from <name>". The app's Activity and the website's notifications page do not list chat notices, but:
--   * the recipient can read the row directly (notifications: recipient reads; body and actor_id);
--   * a notice e-mail not yet sent recomputes "New message from <sender's name>" from actor_id when it is claimed.
-- So after the sender deletes the message, its author stayed named on those paths (chat_deleted_closure.sh E7 FINDING
-- without this draft). Now, when a message is deleted, that game's chat notices naming its author lose the name:
-- actor_id null, body "New message in your game". The notice itself (unread state, counts, the link to the chat) stays.
-- Deliberately broad: a grouped notice may also stand for the same author's other, still live messages; those show
-- their author in the chat itself, so nothing is lost but a name on a notice.
-- Not changed: moderation. A report snapshots what it needs when it is filed (0116 / admin_report_messages); the
-- message row keeps profile_id and deleted_at for authorized server-side processes (service role, admin functions);
-- only what other players can read is anonymised (0171, 0174, this; numbered 0166, 0167, 0168).
create or replace function match_message_deleted_notices() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update notifications n set actor_id = null, body = 'New message in your game'
     where n.kind = 'match_message' and n.match_id = new.match_id and n.actor_id = new.profile_id;
  end if;
  return null;
end $$;
revoke all on function match_message_deleted_notices() from public, anon, authenticated;

drop trigger if exists match_messages_deleted_notices on match_messages;
create trigger match_messages_deleted_notices after update of deleted_at on match_messages
  for each row execute function match_message_deleted_notices();

-- Once, at apply (Paul, 26 Dec: no unnecessary exposure during the campaign): messages deleted BEFORE this migration
-- get the same treatment, so the notices already written for them stop naming their author too. Same rule as the
-- trigger: that game's chat notices whose actor deleted a message there. Nothing is sent; unread state is kept.
update notifications n set actor_id = null, body = 'New message in your game'
 where n.kind = 'match_message' and n.actor_id is not null
   and exists (select 1 from match_messages m where m.match_id = n.match_id and m.profile_id = n.actor_id and m.deleted_at is not null);
