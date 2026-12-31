-- 0102 (chat notices without text, H4): READ-ONLY postcheck, run right after 0102 is committed.
-- Every line must end in OK. Any STOP: report the state; nothing is undone automatically. Restoring 0074's trigger is
-- never the remedy (it copies chat text again): see supabase/rollback/0102_recovery.sql. Changes nothing.
--   psql "$DB" -X -At -F'|' -f supabase/live/chat_0102_postcheck.sql
-- 0102 itself proved, inside its transaction, that no other notification and no moderation evidence changed.
-- P3 checks provenance (the text_free mark only 0102's trigger and rewrite set; clients cannot), never wording: a
-- name chosen to look like a safe notice cannot pass, and a later rename cannot fail a rewritten notice.
select 'P1 the chat trigger function is exactly 0102''s ("New message from <name>", never the text)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'match_message_notify' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'match_message_notify' and pronamespace = 'public'::regnamespace)
            = '2ee95736541a7f0e071987bca48ed625' then 'OK' else 'STOP' end
union all
select 'P2 the email claim is exactly 0102''s (a chat notice''s stored text is never returned)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'claim_notifications_to_email' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'claim_notifications_to_email' and pronamespace = 'public'::regnamespace)
            = '26ea7fa5a8a46ce814a1afa627926195' then 'OK' else 'STOP' end
union all
select 'P3 every chat notice was written or rewritten by 0102 (provenance mark notifications.text_free; not judged by its wording or the sender''s name)',
  (select count(*) filter (where not coalesce((to_jsonb(n) ->> 'text_free')::boolean, false)) || ' without the mark, of ' || count(*)
     from notifications n where n.kind = 'match_message'),
  case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'text_free')
        and not exists (select 1 from notifications n where n.kind = 'match_message' and not coalesce((to_jsonb(n) ->> 'text_free')::boolean, false))
       then 'OK' else 'STOP' end
union all
select 'P4 the chat trigger is still attached to match_messages and enabled',
  coalesce((select t.tgenabled::text from pg_trigger t where t.tgname = 'match_messages_notify' and t.tgrelid = 'public.match_messages'::regclass
              and t.tgfoid = 'public.match_message_notify()'::regprocedure), 'missing'),
  case when (select t.tgenabled from pg_trigger t where t.tgname = 'match_messages_notify' and t.tgrelid = 'public.match_messages'::regclass
               and t.tgfoid = 'public.match_message_notify()'::regprocedure) = 'O' then 'OK' else 'STOP' end
union all
select 'P5 only the server key may run the email claim (anon and authenticated cannot)',
  'anon ' || has_function_privilege('anon', 'public.claim_notifications_to_email(integer)', 'execute')::text
    || ', authenticated ' || has_function_privilege('authenticated', 'public.claim_notifications_to_email(integer)', 'execute')::text
    || ', service_role ' || has_function_privilege('service_role', 'public.claim_notifications_to_email(integer)', 'execute')::text,
  case when not has_function_privilege('anon', 'public.claim_notifications_to_email(integer)', 'execute')
        and not has_function_privilege('authenticated', 'public.claim_notifications_to_email(integer)', 'execute')
        and has_function_privilege('service_role', 'public.claim_notifications_to_email(integer)', 'execute') then 'OK' else 'STOP' end
union all
select 'P6 no client role can read reports (the moderation evidence stays admin-only)',
  'anon ' || has_table_privilege('anon', 'public.reports', 'select')::text || ', authenticated ' || has_table_privilege('authenticated', 'public.reports', 'select')::text,
  case when not has_table_privilege('anon', 'public.reports', 'select') and not has_table_privilege('authenticated', 'public.reports', 'select')
       then 'OK' else 'STOP' end
union all
select 'P7 push text is unchanged (0072: it never carried chat text; 0104 changes only the product name in it)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'push_text' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'push_text' and pronamespace = 'public'::regnamespace)
            in ('543ce74f419fe2385f21512f90ecdab0', 'ccc0c381b0d160d33d794571f7a75bf7') then 'OK' else 'STOP' end
union all
select 'P8 clients cannot set the mark: row security on, no insert policy, update only read_at; the mark defaults to false',
  'row security ' || (select relrowsecurity::text from pg_class where oid = 'public.notifications'::regclass)
    || ', insert/all policies ' || (select count(*) from pg_policy where polrelid = 'public.notifications'::regclass and polcmd in ('a', '*'))
    || ', update text_free ' || coalesce(has_column_privilege('authenticated', 'public.notifications'::regclass, (select attnum from pg_attribute where attrelid = 'public.notifications'::regclass and attname = 'text_free' and not attisdropped), 'update')::text, '-')
    || ', update body ' || has_column_privilege('authenticated', 'public.notifications', 'body', 'update')::text
    || ', default ' || coalesce((select column_default || ' not null ' || (is_nullable = 'NO')::text from information_schema.columns
                                  where table_schema = 'public' and table_name = 'notifications' and column_name = 'text_free'), 'absent'),
  case when (select relrowsecurity from pg_class where oid = 'public.notifications'::regclass)
        and not exists (select 1 from pg_policy where polrelid = 'public.notifications'::regclass and polcmd in ('a', '*'))
        and exists (select 1 from pg_attribute where attrelid = 'public.notifications'::regclass and attname = 'text_free' and not attisdropped)
        and not has_column_privilege('authenticated', 'public.notifications'::regclass, (select attnum from pg_attribute where attrelid = 'public.notifications'::regclass and attname = 'text_free' and not attisdropped), 'update')
        and not has_column_privilege('authenticated', 'public.notifications', 'body', 'update')
        and not has_column_privilege('anon', 'public.notifications'::regclass, (select attnum from pg_attribute where attrelid = 'public.notifications'::regclass and attname = 'text_free' and not attisdropped), 'update')
        and (select column_default = 'false' and is_nullable = 'NO' from information_schema.columns
               where table_schema = 'public' and table_name = 'notifications' and column_name = 'text_free')
       then 'OK' else 'STOP' end;
