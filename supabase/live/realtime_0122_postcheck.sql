-- 0122 (notifications Realtime) postcheck: READ ONLY. Every row must be OK.
select 'Q1 notifications is published for Realtime',
  (select count(*)::text from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'),
  case when exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then 'OK' else 'STOP' end
union all
select 'Q2 row level security still on, own-rows read policy unchanged',
  (select relrowsecurity::text from pg_class where oid = 'public.notifications'::regclass),
  case when (select relrowsecurity from pg_class where oid = 'public.notifications'::regclass)
        and exists (select 1 from pg_policy where polrelid = 'public.notifications'::regclass and polcmd = 'r' and pg_get_expr(polqual, polrelid) in ('(profile_id = auth.uid())', '(profile_id = ( SELECT auth.uid() AS uid))')) then 'OK' else 'STOP' end
union all
select 'Q3 visitors still cannot read notifications; replica identity DEFAULT',
  'anon ' || has_table_privilege('anon', 'public.notifications', 'select')::text || ', identity ' || (select relreplident::text from pg_class where oid = 'public.notifications'::regclass),
  case when not has_table_privilege('anon', 'public.notifications', 'select') and (select relreplident from pg_class where oid = 'public.notifications'::regclass) = 'd' then 'OK' else 'STOP' end
union all
select 'Q4 no other table was added to the publication by 0122 (information: what is published)',
  coalesce((select string_agg(schemaname || '.' || tablename, ', ' order by 1) from pg_publication_tables where pubname = 'supabase_realtime'), 'none'), 'OK';
