-- 0117 (automatic photo screening): READ-ONLY preflight. Every row must end in OK; any STOP: do not apply, report it.
select 'P1 uploads are PAUSED (0117 lands paused; they stay paused until Paul switches them on)',
  coalesce((select value from app_settings where key = 'photo_uploads_paused'), 'not set'),
  case when (select value from app_settings where key = 'photo_uploads_paused') = 'on' then 'OK' else 'STOP' end
union all
select 'P2 0111 and 0112 are applied (photo pre-approval, Apple tokens)',
  coalesce(to_regclass('public.player_photo_pending')::text, 'missing') || ', ' || coalesce(to_regclass('public.apple_tokens')::text, 'missing'),
  case when to_regclass('public.player_photo_pending') is not null and to_regclass('public.apple_tokens') is not null then 'OK' else 'STOP' end
union all
select 'P3 the functions 0117 replaces are exactly the versions it was written against',
  (select string_agg(proname || ' ' || left(md5(prosrc), 8), ', ' order by proname) from pg_proc where pronamespace = 'public'::regnamespace
     and proname in ('set_player_photo', 'remove_player_photo', 'moderator_hide_player_photo', 'player_photo_on_closure', 'claim_photo_upload')),
  case when (select string_agg(proname || ':' || md5(prosrc), ',' order by proname) from pg_proc where pronamespace = 'public'::regnamespace
             and proname in ('set_player_photo', 'remove_player_photo', 'moderator_hide_player_photo', 'player_photo_on_closure', 'claim_photo_upload'))
       = 'claim_photo_upload:bfd4e0832c231d70c27353970bb37016,moderator_hide_player_photo:f15cbd6a72d52344c90a4a9cb25ebf3f,player_photo_on_closure:c8231472728e1ec5506e92ea59d414d3,remove_player_photo:62f5c18988bef55fcbbd739ab436bbfb,set_player_photo:0ef40b33e807b57f797ae1590f415b5a'
       then 'OK' else 'STOP' end
union all
select 'P4 pending photos waiting for review (information; none expected while paused)',
  (select count(*)::text from player_photo_pending), case when (select count(*) from player_photo_pending) = 0 then 'OK' else 'STOP' end;
