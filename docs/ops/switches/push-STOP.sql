-- EMERGENCY STOP: phone notifications. Works at once: the next send hands out nothing. The Bell and Messages keep working.
-- Supabase -> the project concerned -> SQL Editor -> paste -> Run. Expected: push_delivery | off.
update app_settings set value = 'off' where key = 'push_delivery';
select key, value from app_settings where key = 'push_delivery';
