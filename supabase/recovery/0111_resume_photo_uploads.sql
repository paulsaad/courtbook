-- Resume new profile photos after 0111_pause_photo_uploads.sql. Every new photo still waits for a moderator.
update app_settings set value = 'off' where key = 'photo_uploads_paused';
select key, value from app_settings where key = 'photo_uploads_paused';
