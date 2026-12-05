-- 0122 (notifications Realtime) preflight: READ ONLY. Every row must be OK.
select 'P1 the Realtime publication exists (Supabase)',
  coalesce((select pubname from pg_publication where pubname = 'supabase_realtime'), 'missing'),
  case when exists (select 1 from pg_publication where pubname = 'supabase_realtime') then 'OK' else 'STOP' end
union all
select 'P2 notifications has row level security on',
  (select relrowsecurity::text from pg_class where oid = 'public.notifications'::regclass),
  case when (select relrowsecurity from pg_class where oid = 'public.notifications'::regclass) then 'OK' else 'STOP' end
union all
select 'P3 the only read policy is the player''s own rows',
  coalesce((select string_agg(polname || ': ' || pg_get_expr(polqual, polrelid), '; ') from pg_policy where polrelid = 'public.notifications'::regclass and polcmd in ('r', '*')), 'none'),
  case when (select count(*) from pg_policy where polrelid = 'public.notifications'::regclass and polcmd in ('r', '*')) = 1
        and exists (select 1 from pg_policy where polrelid = 'public.notifications'::regclass and polcmd = 'r' and pg_get_expr(polqual, polrelid) = '(profile_id = auth.uid())') then 'OK' else 'STOP' end
union all
select 'P4 visitors cannot read notifications',
  'anon select ' || has_table_privilege('anon', 'public.notifications', 'select')::text,
  case when not has_table_privilege('anon', 'public.notifications', 'select') then 'OK' else 'STOP' end
union all
select 'P5 notifications already published (information; a re-run changes nothing)',
  (select count(*)::text from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'), 'OK'
union all
select 'P6 replica identity is DEFAULT (deletes carry the id only)',
  (select relreplident::text from pg_class where oid = 'public.notifications'::regclass),
  case when (select relreplident from pg_class where oid = 'public.notifications'::regclass) = 'd' then 'OK' else 'STOP' end;
