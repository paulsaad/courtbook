-- Reverse of 0166 (stage s15, Main 26 Dec): conversation_messages exactly as a database at 0165 holds it (catalogue
-- of a local build at 0165, byte for byte; grants are kept by CREATE OR REPLACE). Deleted messages show their
-- author's name again to other members: run only on Paul's decision, as a reviewed forward step (staging-db applies
-- no undo by itself). Tested: 0165 -> 0166 -> this -> schema fingerprint equals 0165's (rollback_s15.sh).
CREATE OR REPLACE FUNCTION public.conversation_messages(p_match uuid, p_after_seq bigint DEFAULT NULL::bigint, p_before_seq bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 100)
 RETURNS TABLE(id uuid, seq bigint, profile_id uuid, name text, body text, created_at timestamp with time zone, deleted boolean, blocked boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not conversation_access(p_match, me) then raise exception 'no_access'; end if;
  return query
  select * from (
    select x.id, x.seq, x.profile_id, p.name,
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
end $function$

;
