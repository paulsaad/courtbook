-- 0166 stage s15 (numbered 26 Dec from draft 0171; Paul: "prepare 0171, 0174 and 0176 for staging"). Paul's WS3: after a player deletes a
-- game-chat message, the thread still showed the author's display name above "Message deleted" (0121 conversation_messages
-- returned profiles.name for every row). Someone who joins the game later then learns who wrote a message that was taken
-- back. Change: for a DELETED message, the name is no longer returned to anyone but its author (the author still sees
-- "You"). Text was already blanked (0042). The row stays (sequence, time, "Message deleted"), so read state, paging and
-- the unread counts are unchanged. Clients already show "Player" for a missing name (mobile app/chat/[id].tsx
-- `m.name ?? "Player"`; website ChatPanel), so no client change and no OTA is needed; c6.1, builds 4/5 and the website
-- keep working (same name and shape). Moderation reads match_messages directly and is unaffected.
-- 24 Dec (Aux's review, aux/107-chat-deleted 38eb33e7): the author's id is withheld from others too, since an id still
-- names the author through the photo and message grouping. Older apps (c6.1, builds 4/5) were read: a null id gives
-- the plain initial avatar, no crash; their "Report or block" on a deleted message then fails with the usual error
-- instead of blocking (Aux's new app hides that action). KNOWN, not changed here: members can still read profile_id of
-- a deleted row directly from match_messages (RLS "members read", 0074; Realtime uses the same rule); the text is
-- blank (0042). Closing that changes what Realtime delivers, so it is a separate reviewed change, not this draft.
-- Not changed (a product decision, Paul): live messages of a player who has LEFT the game keep the author's name for
-- the members who join later, as a chat history does.
create or replace function conversation_messages(p_match uuid, p_after_seq bigint default null, p_before_seq bigint default null, p_limit int default 100)
returns table (id uuid, seq bigint, profile_id uuid, name text, body text, created_at timestamptz, deleted boolean, blocked boolean)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not conversation_access(p_match, me) then raise exception 'no_access'; end if;
  return query
  select * from (
    select x.id, x.seq, case when x.deleted_at is not null and x.profile_id <> me then null else x.profile_id end,
           case when x.deleted_at is not null and x.profile_id <> me then null else p.name end,
           case when x.deleted_at is not null or bl.blocked_id is not null then '' else x.body end,
           x.created_at, x.deleted_at is not null, bl.blocked_id is not null
      from match_messages x join profiles p on p.id = x.profile_id
      left join player_blocks bl on bl.blocker_id = me and bl.blocked_id = x.profile_id
     where x.match_id = p_match and conversation_access(p_match, me)
       and (p_after_seq is null or x.seq > p_after_seq) and (p_before_seq is null or x.seq < p_before_seq)
     -- newer than p_after_seq: the oldest of those first; otherwise the NEWEST page (before p_before_seq if given)
     order by case when p_after_seq is not null then x.seq else -x.seq end
     limit greatest(1, least(coalesce(p_limit, 100), 200))
  ) page order by page.seq;
end $$;
revoke all on function conversation_messages(uuid, bigint, bigint, int) from public, anon;
grant execute on function conversation_messages(uuid, bigint, bigint, int) to authenticated;
