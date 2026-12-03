-- 0111 (photo pre-approval): READ-ONLY postcheck, run right after supabase/migrations/0111_photo_preapproval.sql.
-- Every line must end in OK. Any STOP: 0111 is committed; stop and report. Recovery is forward only
-- (supabase/recovery/0111_pause_photo_uploads.sql, separately approved). Never run 0111_down on a shared database.
--   psql "$DB" -X -At -F'|' -f supabase/live/preapproval_0111_postcheck.sql
select 'P1 the three new tables exist with row security on',
  coalesce(string_agg(t || '=' || coalesce(c.relrowsecurity::text, 'missing'), ' '), '-'),
  case when count(*) filter (where c.relrowsecurity) = 3 then 'OK' else 'STOP' end
  from unnest(array['player_photo_pending', 'photo_decisions', 'player_photo_declined']) t
  left join pg_class c on c.oid = to_regclass('public.' || t)
union all
select 'P2 no application role can read or write them directly (anon, authenticated, service_role)',
  coalesce(string_agg(t || ':' || r || ':' || p, ' ') filter (where to_regclass('public.' || t) is not null and has_table_privilege(r, 'public.' || t, p)), 'none'),
  case when count(*) filter (where to_regclass('public.' || t) is null) = 0
        and count(*) filter (where to_regclass('public.' || t) is not null and has_table_privilege(r, 'public.' || t, p)) = 0 then 'OK' else 'STOP' end
  from unnest(array['player_photo_pending', 'photo_decisions', 'player_photo_declined']) t,
       unnest(array['anon', 'authenticated', 'service_role']) r,
       unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
union all
select 'P3 the decision log is append-only (update/delete and truncate triggers)',
  (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid = to_regclass('public.photo_decisions') and not tgisinternal),
  case when (select count(*) from pg_trigger where tgrelid = to_regclass('public.photo_decisions')
               and tgname in ('photo_decisions_append_only', 'photo_decisions_no_truncate')) = 2 then 'OK' else 'STOP' end
union all
select 'P4 signed-in players and moderators reach 0111 only through its functions (execute: authenticated yes, anon no)',
  coalesce(string_agg(f, ',') filter (where to_regprocedure(f) is null
             or not has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')), 'as intended'),
  case when count(*) filter (where to_regprocedure(f) is null
             or not has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')) = 0 then 'OK' else 'STOP' end
  from unnest(array['public.my_photo()', 'public.my_pending_photo()', 'public.photo_review_queue()', 'public.photo_review_image(uuid,integer)',
                    'public.approve_player_photo(uuid,integer)', 'public.decline_player_photo(uuid,integer,text)']) f
union all
select 'P5 the account-state helper is callable by no application role',
  coalesce(to_regprocedure('public.photo_subject_active(uuid)')::text, 'missing'),
  case when to_regprocedure('public.photo_subject_active(uuid)') is not null
        and not has_function_privilege('anon', 'public.photo_subject_active(uuid)', 'execute')
        and not has_function_privilege('authenticated', 'public.photo_subject_active(uuid)', 'execute')
        and not has_function_privilege('service_role', 'public.photo_subject_active(uuid)', 'execute') then 'OK' else 'STOP' end
union all
select 'P6 a new upload now waits for review, and honours the pause (set_player_photo writes pending, checks photo_uploads_paused)',
  (select (prosrc like '%player_photo_pending%')::text || ' ' || (prosrc like '%photo_uploads_paused%')::text
     from pg_proc where oid = to_regprocedure('public.set_player_photo(uuid,bytea,integer,integer)')),
  case when (select prosrc like '%insert into player_photo_pending%' and prosrc like '%photo_uploads_paused%' and prosrc not like '%insert into player_photos %'
               from pg_proc where oid = to_regprocedure('public.set_player_photo(uuid,bytea,integer,integer)')) then 'OK' else 'STOP' end
union all
select 'P7 removal and account deletion clear the pending photo first',
  (select (prosrc like '%delete from player_photo_pending%')::text from pg_proc where oid = to_regprocedure('public.remove_player_photo()')) || ' '
    || (select (prosrc like '%delete from player_photo_pending%')::text from pg_proc where oid = to_regprocedure('public.player_photo_on_closure()')),
  case when (select prosrc like '%delete from player_photo_pending%' from pg_proc where oid = to_regprocedure('public.remove_player_photo()'))
        and (select prosrc like '%delete from player_photo_pending%' from pg_proc where oid = to_regprocedure('public.player_photo_on_closure()')) then 'OK' else 'STOP' end
union all
select 'P8 the closed-account lock-out covers the three new tables',
  (select count(*) from pg_trigger where tgname = 'closed_account_lockout'
     and tgrelid in (to_regclass('public.player_photo_pending'), to_regclass('public.photo_decisions'), to_regclass('public.player_photo_declined')))::text || '/3',
  case when (select count(*) from pg_trigger where tgname = 'closed_account_lockout'
     and tgrelid in (to_regclass('public.player_photo_pending'), to_regclass('public.photo_decisions'), to_regclass('public.player_photo_declined'))) = 3
       then 'OK' else 'STOP' end
union all
select 'P9 activation gate: at least one OPERATIONAL photo moderator: assigned, and passing everything is_photo_moderator() checks (admin, not suspended, not closing), with a usable sign-in (email confirmed, not banned) used in the last 14 days (docs/release/gates-0111-0112.md)',
  (select count(*) from photo_moderators)::text || ' assigned, ' || (select count(*) from photo_moderators m join profiles p on p.id = m.profile_id join auth.users u on u.id = m.profile_id
       where 'admin' = any(p.roles)
         and not exists (select 1 from account_suspensions s where s.profile_id = m.profile_id)
         and not deletion_requested(m.profile_id)
         and (to_jsonb(u) ->> 'email_confirmed_at') is not null
         and coalesce((to_jsonb(u) ->> 'banned_until')::timestamptz, '-infinity'::timestamptz) < now()
         and (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz > now() - interval '14 days')::text || ' operational',
  case when (select count(*) from photo_moderators m join profiles p on p.id = m.profile_id join auth.users u on u.id = m.profile_id
       where 'admin' = any(p.roles)
         and not exists (select 1 from account_suspensions s where s.profile_id = m.profile_id)
         and not deletion_requested(m.profile_id)
         and (to_jsonb(u) ->> 'email_confirmed_at') is not null
         and coalesce((to_jsonb(u) ->> 'banned_until')::timestamptz, '-infinity'::timestamptz) < now()
         and (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz > now() - interval '14 days') >= 1 then 'OK' else 'STOP' end
union all
select 'P10 (information) approved, pending, decisions; uploads paused setting',
  (select count(*) from player_photos)::text || ' approved, '
    || coalesce((select count(*) from player_photo_pending)::text, '-') || ' pending, '
    || coalesce((select count(*) from photo_decisions)::text, '-') || ' decisions; photo_uploads_paused = '
    || coalesce((select value from app_settings where key = 'photo_uploads_paused'), '(absent)'),
  'OK';
