-- 0120 (5 Dec; Aux #271/#276, app/after-main): publish the notifications table for Supabase Realtime, so an open app
-- re-reads Activity and the bell as soon as a notice is written, refreshed or read on another device (the app already
-- subscribes to INSERT and UPDATE on the player's own rows; until this is applied it receives nothing and polls).
-- An ACTIVATION: separately authorized (staging-db apply needs authorize 'apply 0120 notifications realtime on staging').
-- Re-runnable. Checks: supabase/live/realtime_0120_preflight.sql and _postcheck.sql. Undo: supabase/rollback/0120_down.sql.
--
-- Privacy: Realtime delivers a row change to a subscriber only if that subscriber may SELECT the row under the table's
-- RLS ("notifications: own read": profile_id = auth.uid()); a visitor (anon) has no select at all. Nothing else is
-- published. DELETE events carry the primary key only (replica identity stays DEFAULT); the app does not subscribe to
-- them. Local databases have no supabase_realtime publication: there this does nothing.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
