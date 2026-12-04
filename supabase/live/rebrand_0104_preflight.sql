-- 0104 (MatchSlot player texts): READ-ONLY preflight, run before supabase/migrations/0104_matchslot_player_texts.sql
-- (after 0102). Every line must end in OK. Any STOP: do not apply; report it. Changes nothing (selects only).
--   psql "$DB" -X -At -F'|' -f supabase/live/rebrand_0104_preflight.sql
-- 0104 replaces three functions whole; it must replace exactly the versions it was written against (0072, 0074, 0077).
-- A different definition means someone changed it since: 0104 would silently undo that change, so stop.
select 'R1 0102 is applied first (the chat notice function no longer copies text)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'match_message_notify' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'match_message_notify' and pronamespace = 'public'::regnamespace)
            <> '13588dcf1818f66bc24786a40b74905f' then 'OK' else 'STOP' end
union all
select 'R2 push_text is exactly 0072''s (CourtBook)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'push_text' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'push_text' and pronamespace = 'public'::regnamespace)
            = '543ce74f419fe2385f21512f90ecdab0' then 'OK' else 'STOP' end
union all
select 'R3 resolve_court is exactly 0074''s (CourtBook)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'resolve_court' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'resolve_court' and pronamespace = 'public'::regnamespace)
            = 'b7240c783280f8c838e068b80db1bf6e' then 'OK' else 'STOP' end
union all
select 'R4 blocks_direct_insert_refused is exactly 0077''s (CourtBook)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'blocks_direct_insert_refused' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'blocks_direct_insert_refused' and pronamespace = 'public'::regnamespace)
            = '749964138c9cdf71ce64e607b3bc2511' then 'OK' else 'STOP' end
union all
select 'R5 each of the three exists exactly once (one overload)',
  (select string_agg(proname || ' ' || n, ', ' order by proname) from (select proname, count(*) n from pg_proc
     where pronamespace = 'public'::regnamespace and proname in ('push_text', 'resolve_court', 'blocks_direct_insert_refused') group by proname) x),
  case when (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('push_text', 'resolve_court', 'blocks_direct_insert_refused')) = 3
       then 'OK' else 'STOP' end;
