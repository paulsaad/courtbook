-- Forward recovery for Apple token storage (0112): PAUSE capturing new Apple refresh tokens, e.g. while the token key
-- is being replaced or a capture problem is investigated. Run by Paul's approval only, with the server key or in the
-- SQL editor. Changes ONE setting; touches no stored token.
--   new captures:        refused ("capture_paused"; the route answers 503; the app ignores it, sign-in unaffected)
--   stored tokens:       kept; still revoked when their account is deleted
--   due revocations:     continue (deletion processing and the retry schedule)
--   72-hour expiry:      continues (the retry schedule runs it whatever the Apple configuration)
-- Undo: supabase/recovery/0112_resume_capture.sql.
insert into app_settings (key, value) values ('apple_token_capture_paused', 'on')
on conflict (key) do update set value = 'on';
select key, value from app_settings where key = 'apple_token_capture_paused';
