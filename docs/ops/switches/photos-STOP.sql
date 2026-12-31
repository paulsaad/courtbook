-- EMERGENCY STOP: new profile photos. Works at once: uploads answer "paused". Photos already published stay; an admin hides one
-- from the report, and its owner can remove it. Supabase -> the project concerned -> SQL Editor -> paste -> Run.
-- Expected: photo_uploads_paused | on.
insert into app_settings (key, value) values ('photo_uploads_paused', 'on') on conflict (key) do update set value = 'on';
select key, value from app_settings where key = 'photo_uploads_paused';
