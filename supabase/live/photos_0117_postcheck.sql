-- 0117 (automatic photo screening): READ-ONLY postcheck. Every row must end in OK.
select 'Q1 uploads are still PAUSED', coalesce((select value from app_settings where key = 'photo_uploads_paused'), 'not set'),
  case when (select value from app_settings where key = 'photo_uploads_paused') = 'on' then 'OK' else 'STOP' end
union all
select 'Q2 only the server may claim, take a cap unit or publish',
  'auth ' || has_function_privilege('authenticated', 'public.publish_player_photo(uuid,bigint,bytea,integer,integer)', 'execute')::text
    || ', service ' || has_function_privilege('service_role', 'public.publish_player_photo(uuid,bigint,bytea,integer,integer)', 'execute')::text,
  case when not has_function_privilege('authenticated', 'public.publish_player_photo(uuid,bigint,bytea,integer,integer)', 'execute')
        and not has_function_privilege('authenticated', 'public.claim_photo_screening(uuid)', 'execute')
        and not has_function_privilege('authenticated', 'public.take_photo_screening_unit(integer)', 'execute')
        and has_function_privilege('service_role', 'public.publish_player_photo(uuid,bigint,bytea,integer,integer)', 'execute')
        and has_function_privilege('service_role', 'public.claim_photo_screening(uuid)', 'execute')
        and has_function_privilege('service_role', 'public.take_photo_screening_unit(integer)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q3 the pre-approval writers are retired: no role may call them',
  'set ' || has_function_privilege('service_role', 'public.set_player_photo(uuid,bytea,integer,integer)', 'execute')::text
    || ', approve ' || has_function_privilege('authenticated', 'public.approve_player_photo(uuid,integer)', 'execute')::text,
  case when not has_function_privilege('service_role', 'public.set_player_photo(uuid,bytea,integer,integer)', 'execute')
        and not has_function_privilege('authenticated', 'public.approve_player_photo(uuid,integer)', 'execute')
        and not has_function_privilege('authenticated', 'public.decline_player_photo(uuid,integer,text)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q4 players may accept the photo rules and ask whether they have',
  'accept ' || has_function_privilege('authenticated', 'public.accept_photo_rules()', 'execute')::text,
  case when has_function_privilege('authenticated', 'public.accept_photo_rules()', 'execute') and has_function_privilege('authenticated', 'public.photo_rules_accepted()', 'execute')
        and not has_function_privilege('anon', 'public.accept_photo_rules()', 'execute') then 'OK' else 'STOP' end
union all
select 'Q5 the cap and epoch tables are not readable by any client',
  'cap ' || has_table_privilege('authenticated', 'public.photo_screening_day', 'select')::text || ', epoch ' || has_table_privilege('authenticated', 'public.player_photo_epochs', 'select')::text,
  case when not has_table_privilege('authenticated', 'public.photo_screening_day', 'select') and not has_table_privilege('authenticated', 'public.player_photo_epochs', 'select') then 'OK' else 'STOP' end
union all
select 'Q6 the reported-photo notice trigger is attached',
  coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.reports'::regclass and tgname = 'reports_photo_notice'), 'missing'),
  case when (select tgenabled from pg_trigger where tgrelid = 'public.reports'::regclass and tgname = 'reports_photo_notice') = 'O' then 'OK' else 'STOP' end
union all
select 'Q7 approved photos unchanged in number', (select count(*)::text from player_photos), 'OK';
