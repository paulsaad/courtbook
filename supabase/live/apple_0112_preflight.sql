-- 0112 (Apple token storage for revocation): READ-ONLY preflight, run before supabase/migrations/0112_apple_token_revocation.sql.
-- Every line must end in OK. Any STOP: do not apply; report it. Changes nothing (selects only).
--   psql "$DB" -X -At -F'|' -f supabase/live/apple_0112_preflight.sql
-- Applying 0112 activates nothing: no token is stored until the hosting environment has APPLE_TOKEN_KEY and the Apple
-- variables (capture answers 503 until then) and an app build sends codes (EXPO_PUBLIC_APPLE_TOKEN_CAPTURE, #204). Those
-- are separate approvals per environment (docs/release/CONFIGURATION.md §4). Once 0112 is applied, the deletion-retry
-- run must be scheduled wherever it is applied: it runs the 72-hour retention sweep.
-- Recovery after it is applied is forward only (supabase/recovery/0112_pause_capture.sql); its undo is local development only.
select 'F1 0086 is applied (one-confirmation deletion: the closing statuses the trigger reads)',
  coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'account_deletions_status_check'
              and c.conrelid = to_regclass('public.account_deletions')), 'missing'),
  case when (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'account_deletions_status_check'
               and c.conrelid = to_regclass('public.account_deletions')) like '%data_removed%'
        and (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'account_deletions_status_check'
               and c.conrelid = to_regclass('public.account_deletions')) like '%done%' then 'OK' else 'STOP' end
union all
select 'F2 0112 is not applied yet (no token table, no store function, no closure trigger)',
  coalesce(to_regclass('public.apple_tokens')::text, '-') || ' '
    || coalesce(to_regprocedure('public.apple_token_store(uuid,text,bytea,bytea,text)')::text, '-') || ' '
    || exists (select 1 from pg_trigger where tgname = 'apple_token_on_closure')::text,
  case when to_regclass('public.apple_tokens') is null and to_regprocedure('public.apple_token_store(uuid,text,bytea,bytea,text)') is null
        and not exists (select 1 from pg_trigger where tgname = 'apple_token_on_closure') then 'OK' else 'STOP' end
union all
select 'F3 the objects 0112 builds on exist',
  coalesce(string_agg(o, ',') filter (where not present), 'all present'),
  case when count(*) filter (where not present) = 0 then 'OK' else 'STOP' end
  from (select o, case when o like '%(%' then to_regprocedure(o) is not null else to_regclass(o) is not null end as present
          from unnest(array['public.profiles', 'public.account_deletions', 'public.app_settings', 'public.deletion_requested(uuid)',
                            'public.refuse_writes_by_closed_account()', 'gen_random_uuid()']) o) x
union all
select 'F4 the account-deletion row names its subject (subject_id), which the trigger keys on',
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'account_deletions' and column_name = 'subject_id')::text,
  case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'account_deletions' and column_name = 'subject_id')
       then 'OK' else 'STOP' end
union all
select 'F5 (information) deletions in progress now (closing or closed); capture pause setting',
  (select count(*) filter (where status in ('closing', 'closed', 'held')) from account_deletions)::text || ' in progress; apple_token_capture_paused = '
    || coalesce((select value from app_settings where key = 'apple_token_capture_paused'), '(absent)'),
  'OK';
