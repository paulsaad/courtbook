-- 0167 stage s15 (numbered 26 Dec from draft 0174; Paul: "prepare 0171, 0174 and 0176 for staging"). Goes with draft 0171.
-- 0171 hides a deleted message's author (name and id) in conversation_messages, the function both apps and the website
-- read. Two other client paths still name the author of another person's deleted message:
--   (1) match_messages_list (0074), the older read: still granted to every signed-in user; returns profile_id and name
--       for deleted rows (only the text is blanked);
--   (2) the table itself through the database API: RLS "match_messages: members read" (0074) lets any member select
--       profile_id of a deleted row.
-- This draft closes both, with the same rule as 0171: a deleted message is anonymous to everyone but its author.
-- Moderation is unchanged: reports keep their own snapshot, admins read through security-definer functions, and the
-- row itself (author, time, sequence) stays in the table for audit.
-- Clients checked (Aux, 24 Dec): no app or website subscribes to match_messages through Realtime; the website's send
-- uses insert(...).select(...) on the sender's OWN row, which the policy keeps; the e2e journeys read the table as the
-- database owner, not through RLS.

create or replace function match_messages_list(p_match uuid, p_after timestamptz)
returns table (id uuid, profile_id uuid, name text, body text, created_at timestamptz, deleted boolean, blocked boolean)
language sql stable security definer set search_path = public as $$
  select x.id,
         case when x.deleted_at is not null and x.profile_id <> auth.uid() then null else x.profile_id end,
         case when x.deleted_at is not null and x.profile_id <> auth.uid() then null else p.name end,
         case when x.deleted_at is not null or bl.blocked_id is not null then '' else x.body end,
         x.created_at, x.deleted_at is not null, bl.blocked_id is not null
  from match_messages x join profiles p on p.id = x.profile_id
  left join player_blocks bl on bl.blocker_id = auth.uid() and bl.blocked_id = x.profile_id
  where x.match_id = p_match and is_match_member(p_match) and (p_after is null or x.created_at > p_after)
    and not exists (select 1 from match_hidden h where h.match_id = p_match and h.profile_id = auth.uid())
  order by x.created_at;
$$;
revoke execute on function match_messages_list(uuid, timestamptz) from public, anon;
grant execute on function match_messages_list(uuid, timestamptz) to authenticated;

drop policy if exists "match_messages: members read" on match_messages;
create policy "match_messages: members read" on match_messages for select using (
  is_match_member(match_id)
  and not exists (select 1 from player_blocks b where b.blocker_id = auth.uid() and b.blocked_id = match_messages.profile_id)
  and (deleted_at is null or profile_id = auth.uid()));
