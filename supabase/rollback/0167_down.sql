-- Reverse of 0167 (stage s15, Main 26 Dec): match_messages_list and the 'match_messages: members read' policy exactly
-- as a database at 0166 holds them (both unchanged since 0074). Run only on Paul's decision, as a reviewed forward
-- step. Tested: 0166 -> 0167 -> this -> schema fingerprint equals 0166's (rollback_s15.sh).
CREATE OR REPLACE FUNCTION public.match_messages_list(p_match uuid, p_after timestamp with time zone)
 RETURNS TABLE(id uuid, profile_id uuid, name text, body text, created_at timestamp with time zone, deleted boolean, blocked boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select x.id, x.profile_id, p.name,
         case when x.deleted_at is not null or bl.blocked_id is not null then '' else x.body end,
         x.created_at, x.deleted_at is not null, bl.blocked_id is not null
  from match_messages x join profiles p on p.id = x.profile_id
  left join player_blocks bl on bl.blocker_id = auth.uid() and bl.blocked_id = x.profile_id
  where x.match_id = p_match and is_match_member(p_match) and (p_after is null or x.created_at > p_after)
    and not exists (select 1 from match_hidden h where h.match_id = p_match and h.profile_id = auth.uid())
  order by x.created_at;
$function$

;
drop policy if exists "match_messages: members read" on public.match_messages;
create policy "match_messages: members read" on public.match_messages for select using ((is_match_member(match_id) AND (NOT (EXISTS ( SELECT 1
   FROM player_blocks b
  WHERE ((b.blocker_id = auth.uid()) AND (b.blocked_id = match_messages.profile_id)))))));
