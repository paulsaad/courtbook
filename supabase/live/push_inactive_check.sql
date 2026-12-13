-- Push is completely inactive: READ ONLY (WS3, 13 Dec; prepared, never run). Run it any time, on staging or live, before
-- push is authorized and after it is turned off again: .github/scripts/run-check.sh <db> supabase/live/push_inactive_check.sql status
-- Rows: item|detail|OK or STOP. Every row must be OK. Counts only: no token, no device, no account is printed.
select 'push_delivery is off', coalesce((select value from app_settings where key = 'push_delivery'), 'missing'),
       case when coalesce((select value from app_settings where key = 'push_delivery'), 'off') = 'off' then 'OK' else 'STOP' end
union all select 'only the database owner can change the switch (guard trigger present)', (select count(*) from pg_trigger where tgname = 'app_settings_push_delivery_guard')::text,
       case when exists (select 1 from pg_trigger where tgname = 'app_settings_push_delivery_guard' and tgenabled <> 'D') then 'OK' else 'STOP' end
union all select 'nothing sent in the last 24 h', (select count(*) from push_outbox where sent_at > now() - interval '24 hours')::text,
       case when not exists (select 1 from push_outbox where sent_at > now() - interval '24 hours') then 'OK' else 'STOP' end
union all select 'nothing claimed by a sender now', (select count(*) from push_outbox where claimed_until > now())::text,
       case when not exists (select 1 from push_outbox where claimed_until > now()) then 'OK' else 'STOP' end
union all select 'no receipt waiting to be checked', (select count(*) from push_outbox where ticket_id is not null and receipt_checked_at is null)::text,
       case when not exists (select 1 from push_outbox where ticket_id is not null and receipt_checked_at is null) then 'OK' else 'STOP' end
union all select 'no device registered or refreshed in the last 24 h (registration is refused while off)', (select count(*) from push_devices where coalesce(last_seen, bound_at) > now() - interval '24 hours')::text,
       case when not exists (select 1 from push_devices where coalesce(last_seen, bound_at) > now() - interval '24 hours') then 'OK' else 'STOP' end
union all select 'no proof-of-possession challenge pending', (select count(*) from push_token_challenges where confirmed_at is null and expires_at > now())::text,
       case when not exists (select 1 from push_token_challenges where confirmed_at is null and expires_at > now()) then 'OK' else 'STOP' end
union all select 'information: devices on record (any age)', (select count(*) from push_devices)::text, 'OK'
union all select 'information: queued jobs (pending), never sent while off; they expire after 24 h', (select count(*) from push_outbox where status = 'pending')::text, 'OK';
