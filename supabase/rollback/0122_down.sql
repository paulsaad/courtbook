-- Undo 0122: stop publishing notifications for Realtime. Apps fall back to polling (60 s on Home, focus, foreground).
do $$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime drop table public.notifications;
  end if;
end $$;
