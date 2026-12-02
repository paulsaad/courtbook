-- 0104 (MatchSlot player texts): READ-ONLY postcheck, run right after 0104 is committed. Every line must end in OK.
--   psql "$DB" -X -At -F'|' -f supabase/live/rebrand_0104_postcheck.sql
-- The three functions are exactly 0104's; no function a player's request can reach names CourtBook outside a comment.
select 'Q1 push_text is 0104''s (MatchSlot)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'push_text' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'push_text' and pronamespace = 'public'::regnamespace)
            = 'ccc0c381b0d160d33d794571f7a75bf7' then 'OK' else 'STOP' end
union all
select 'Q2 resolve_court is 0104''s (MatchSlot)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'resolve_court' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'resolve_court' and pronamespace = 'public'::regnamespace)
            = 'df5e880872104e0eb73a53d8f67ad5a5' then 'OK' else 'STOP' end
union all
select 'Q3 blocks_direct_insert_refused is 0104''s (MatchSlot)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'blocks_direct_insert_refused' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'blocks_direct_insert_refused' and pronamespace = 'public'::regnamespace)
            = 'f8764ad6a6ddacd168ec2a3349ae0033' then 'OK' else 'STOP' end
union all
select 'Q4 no function source names CourtBook outside comments',
  coalesce((select string_agg(proname, ', ') from pg_proc where pronamespace = 'public'::regnamespace
            and regexp_replace(prosrc, '--[^\n]*', '', 'g') like '%CourtBook%'), 'none'),
  case when not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
            and regexp_replace(prosrc, '--[^\n]*', '', 'g') like '%CourtBook%') then 'OK' else 'STOP' end
union all
select 'Q5 grants unchanged: authenticated may run resolve_court; anon and authenticated may not run push_text',
  'resolve_court ' || has_function_privilege('authenticated', 'public.resolve_court(uuid,uuid)', 'execute')::text
    || ', push_text anon ' || has_function_privilege('anon', 'public.push_text(uuid)', 'execute')::text
    || ' authenticated ' || has_function_privilege('authenticated', 'public.push_text(uuid)', 'execute')::text,
  case when has_function_privilege('authenticated', 'public.resolve_court(uuid,uuid)', 'execute')
        and not has_function_privilege('anon', 'public.push_text(uuid)', 'execute')
        and not has_function_privilege('authenticated', 'public.push_text(uuid)', 'execute') then 'OK' else 'STOP' end;
