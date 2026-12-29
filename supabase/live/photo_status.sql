-- Photo uploads: current state, READ ONLY (Main, 22 Dec). Reports; never fails because uploads are on or off.
-- Replaces using photos_0117_postcheck (written when uploads had to stay paused, so it went red when they were on).
-- Every row ends in OK unless the setup itself is broken (a missing table or function), which ends in STOP.
select 'uploads', case coalesce((select value from app_settings where key = 'photo_uploads_paused'), 'not set')
                    when 'on' then 'PAUSED (photo_uploads_paused = on)' else 'ON (photo_uploads_paused = ' || coalesce((select value from app_settings where key = 'photo_uploads_paused'), 'not set') || ')' end, 'OK'
union all select 'screening and publishing functions present',
  (to_regprocedure('public.publish_player_photo(uuid,bigint,bytea,integer,integer)') is not null and to_regprocedure('public.claim_photo_screening(uuid)') is not null)::text,
  case when to_regprocedure('public.publish_player_photo(uuid,bigint,bytea,integer,integer)') is not null and to_regprocedure('public.claim_photo_screening(uuid)') is not null then 'OK' else 'STOP' end
union all select 'screening units used today (UTC day)', coalesce((select used::text from photo_screening_day where day = (now() at time zone 'utc')::date), '0'), 'OK'
union all select 'approved photos', (select count(*)::text from player_photos), 'OK'
union all select 'photo decisions in the last 7 days', (select count(*)::text from photo_decisions where decided_at > now() - interval '7 days'), 'OK';
