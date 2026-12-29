-- 0122 (notifications Realtime) preflight: READ ONLY. Every row must be OK.
select 'P1 the Realtime publication exists (Supabase)',
  coalesce((select pubname from pg_publication where pubname = 'supabase_realtime'), 'missing'),
  case when exists (select 1 from pg_publication where pubname = 'supabase_realtime') then 'OK' else 'STOP' end
union all
select 'P2 notifications has row level security on',
  (select relrowsecurity::text from pg_class where oid = 'public.notifications'::regclass),
  case when (select relrowsecurity from pg_class where oid = 'public.notifications'::regclass) then 'OK' else 'STOP' end
union all
-- (28 Dec, draft 128) "only" counts the policies that GRANT reads (permissive). A restrictive policy can only narrow
-- them (draft 128's "closed accounts read nothing"), so it is shown but never makes this STOP.
select 'P3 the only read policy is the player''s own rows',
  coalesce((select string_agg(case when polpermissive then '' else 'restrictive ' end || polname || ': ' || pg_get_expr(polqual, polrelid), '; ' order by polpermissive desc, polname) from pg_policy where polrelid = 'public.notifications'::regclass and polcmd in ('r', '*')), 'none'),
  case when (select count(*) from pg_policy where polrelid = 'public.notifications'::regclass and polcmd in ('r', '*') and polpermissive) = 1
        and exists (select 1 from pg_policy where polrelid = 'public.notifications'::regclass and polcmd = 'r' and polpermissive and pg_get_expr(polqual, polrelid) in ('(profile_id = auth.uid())', '(profile_id = ( SELECT auth.uid() AS uid))')) then 'OK' else 'STOP' end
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
