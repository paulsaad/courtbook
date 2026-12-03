-- 0112 (Apple token storage for revocation): READ-ONLY postcheck, run right after supabase/migrations/0112_apple_token_revocation.sql.
-- Every line must end in OK. Any STOP: 0112 is committed; stop and report. Recovery is forward only
-- (supabase/recovery/0112_pause_capture.sql, separately approved). Never run 0112_down on a shared database.
-- Prints counts only: never a token, an Apple id or an account id.
--   psql "$DB" -X -At -F'|' -f supabase/live/apple_0112_postcheck.sql
select 'P1 apple_tokens exists with row security on and no policy',
  coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.apple_tokens')), 'missing') || ' '
    || (select count(*) from pg_policy where polrelid = to_regclass('public.apple_tokens'))::text || ' policies',
  case when (select relrowsecurity from pg_class where oid = to_regclass('public.apple_tokens'))
        and (select count(*) from pg_policy where polrelid = to_regclass('public.apple_tokens')) = 0 then 'OK' else 'STOP' end
union all
select 'P2 no application role can read or write the table directly (anon, authenticated, service_role)',
  coalesce(string_agg(r || ':' || p, ' ') filter (where has_table_privilege(r, 'public.apple_tokens', p)), 'none'),
  case when count(*) filter (where has_table_privilege(r, 'public.apple_tokens', p)) = 0 then 'OK' else 'STOP' end
  from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
union all
select 'P3 the seven server functions: the server key only (service_role yes; anon and authenticated no)',
  coalesce(string_agg(f, ',') filter (where to_regprocedure(f) is null or not has_function_privilege('service_role', f, 'execute')
             or has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')), 'as intended'),
  case when count(*) filter (where to_regprocedure(f) is null or not has_function_privilege('service_role', f, 'execute')
             or has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')) = 0 then 'OK' else 'STOP' end
  from unnest(array['public.apple_token_store(uuid,text,bytea,bytea,text)', 'public.apple_token_begin_revocation(uuid)',
                    'public.apple_token_claim(uuid,integer)', 'public.apple_token_result(uuid,text,text)', 'public.apple_token_expire()',
                    'public.apple_token_forget(uuid,text)', 'public.apple_token_pending(uuid)']) f
union all
select 'P4 the deletion data step makes revocation due (trigger on account_deletions) and the trigger function is callable by no role',
  exists (select 1 from pg_trigger where tgname = 'apple_token_on_closure' and tgrelid = to_regclass('public.account_deletions'))::text,
  case when exists (select 1 from pg_trigger where tgname = 'apple_token_on_closure' and tgrelid = to_regclass('public.account_deletions'))
        and not has_function_privilege('service_role', 'public.apple_token_on_closure()', 'execute')
        and not has_function_privilege('authenticated', 'public.apple_token_on_closure()', 'execute') then 'OK' else 'STOP' end
union all
select 'P5 storing honours the capture pause (apple_token_store reads apple_token_capture_paused)',
  (select (prosrc like '%apple_token_capture_paused%')::text from pg_proc where oid = to_regprocedure('public.apple_token_store(uuid,text,bytea,bytea,text)')),
  case when (select prosrc like '%apple_token_capture_paused%' from pg_proc where oid = to_regprocedure('public.apple_token_store(uuid,text,bytea,bytea,text)'))
       then 'OK' else 'STOP' end
union all
select 'P6 the closed-account lock-out covers apple_tokens',
  exists (select 1 from pg_trigger where tgname = 'closed_account_lockout' and tgrelid = to_regclass('public.apple_tokens'))::text,
  case when exists (select 1 from pg_trigger where tgname = 'closed_account_lockout' and tgrelid = to_regclass('public.apple_tokens')) then 'OK' else 'STOP' end
union all
select 'P7 no revocation is past its 72-hour deadline (the retention sweep runs with deletion retry)',
  (select count(*) from apple_tokens where revoke_deadline is not null and revoke_deadline < now() - interval '1 hour')::text || ' overdue',
  case when (select count(*) from apple_tokens where revoke_deadline is not null and revoke_deadline < now() - interval '1 hour') = 0 then 'OK' else 'STOP' end
union all
select 'P8 (information) tokens held, revocations due, retrying; capture pause setting',
  (select count(*) from apple_tokens)::text || ' held, '
    || (select count(*) from apple_tokens where revoke_after is not null)::text || ' due, '
    || (select count(*) from apple_tokens where attempts > 0)::text || ' retried; apple_token_capture_paused = '
    || coalesce((select value from app_settings where key = 'apple_token_capture_paused'), '(absent)'),
  'OK';
