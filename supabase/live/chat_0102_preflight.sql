-- 0102 (chat notices without text, H4): READ-ONLY preflight, run before supabase/migrations/0102_chat_notices_without_text.sql
-- (after 0101). Every line must end in OK. Any STOP: do not apply; report it. Changes nothing (selects only).
-- F9 bounds how long 0102 holds notifications exclusively (until its COMMIT): measured with players reading and writing
-- (supabase/tests/chat_privacy/volume.sh), 50k notifications took 0.44 s, 500k 5.2 s, and 2M 32 s, when player
-- requests hit the 8 s statement timeout. Above 100k, stop and plan a different approach instead.
--   psql "$DB" -X -At -F'|' -f supabase/live/chat_0102_preflight.sql
-- 0102 replaces two functions; it must replace exactly the versions it was written against (0074's trigger, 0026's
-- claim). 0102 checks inside its own transaction that no other notification and no moderation evidence changes.
select 'F1 0101 is applied first (player photos)',
  coalesce(to_regclass('public.player_photos')::text, 'missing'),
  case when to_regclass('public.player_photos') is not null then 'OK' else 'STOP' end
union all
select 'F2 the chat trigger function is exactly 0074''s (copies text; 0102 not applied yet)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'match_message_notify' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'match_message_notify' and pronamespace = 'public'::regnamespace)
            = '13588dcf1818f66bc24786a40b74905f' then 'OK' else 'STOP' end
union all
select 'F3 the email claim is exactly 0026''s',
  coalesce((select md5(prosrc) from pg_proc where proname = 'claim_notifications_to_email' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'claim_notifications_to_email' and pronamespace = 'public'::regnamespace)
            = 'f62783ef40a7fc1471a96946b35e2058' then 'OK' else 'STOP' end
union all
select 'F4 the chat trigger is attached to match_messages and enabled',
  coalesce((select t.tgenabled::text from pg_trigger t where t.tgname = 'match_messages_notify' and t.tgrelid = 'public.match_messages'::regclass
              and t.tgfoid = 'public.match_message_notify()'::regprocedure), 'missing'),
  case when (select t.tgenabled from pg_trigger t where t.tgname = 'match_messages_notify' and t.tgrelid = 'public.match_messages'::regclass
               and t.tgfoid = 'public.match_message_notify()'::regprocedure) = 'O' then 'OK' else 'STOP' end
union all
select 'F5 only the server key may run the email claim (anon and authenticated cannot)',
  'anon ' || has_function_privilege('anon', 'public.claim_notifications_to_email(integer)', 'execute')::text
    || ', authenticated ' || has_function_privilege('authenticated', 'public.claim_notifications_to_email(integer)', 'execute')::text
    || ', service_role ' || has_function_privilege('service_role', 'public.claim_notifications_to_email(integer)', 'execute')::text,
  case when not has_function_privilege('anon', 'public.claim_notifications_to_email(integer)', 'execute')
        and not has_function_privilege('authenticated', 'public.claim_notifications_to_email(integer)', 'execute')
        and has_function_privilege('service_role', 'public.claim_notifications_to_email(integer)', 'execute') then 'OK' else 'STOP' end
union all
select 'F6 no client role can read reports (the moderation evidence stays admin-only)',
  'anon ' || has_table_privilege('anon', 'public.reports', 'select')::text || ', authenticated ' || has_table_privilege('authenticated', 'public.reports', 'select')::text,
  case when not has_table_privilege('anon', 'public.reports', 'select') and not has_table_privilege('authenticated', 'public.reports', 'select')
       then 'OK' else 'STOP' end
union all
select 'F7 (information) chat notices: total (0102 rewrites every one) / unread / not yet emailed',
  (select count(*) || ' / ' || count(*) filter (where n.read_at is null) || ' / ' || count(*) filter (where n.emailed_at is null)
     from notifications n where n.kind = 'match_message'),
  'OK'
union all
select 'F8 the provenance mark does not exist yet (notifications.text_free; 0102 adds it)',
  coalesce((select data_type from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'text_free'), 'absent'),
  case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'text_free')
       then 'OK' else 'STOP' end
union all
select 'F9 notifications are few enough for 0102''s brief exclusive lock (at most 100000; measured ~1 s here, Supabase''s player statement timeout is 8 s)',
  (select count(*)::text from notifications),
  case when (select count(*) from notifications) <= 100000 then 'OK' else 'STOP' end;

