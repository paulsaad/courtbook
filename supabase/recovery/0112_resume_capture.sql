-- Resume capturing Apple refresh tokens after supabase/recovery/0112_pause_capture.sql. Paul's approval only.
-- Accounts that signed in with Apple while paused are captured at their next Apple sign-in or connection on iOS.
update app_settings set value = 'off' where key = 'apple_token_capture_paused';
select key, value from app_settings where key = 'apple_token_capture_paused';
