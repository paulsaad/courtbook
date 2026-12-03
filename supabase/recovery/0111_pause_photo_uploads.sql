-- Forward recovery for photo pre-approval (0111): PAUSE new profile photos while moderation is unavailable.
-- Run by Paul's approval only, with the server key or in the SQL editor. Changes ONE setting; touches no photo.
--   approved photos: still shown as before        pending photos: kept, still reviewable
--   decision log: untouched                       new uploads: refused ("uploads_paused", HTTP 503)
-- Undo: supabase/recovery/0111_resume_photo_uploads.sql.
insert into app_settings (key, value) values ('photo_uploads_paused', 'on')
on conflict (key) do update set value = 'on';
select key, value from app_settings where key = 'photo_uploads_paused';
