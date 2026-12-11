-- 0135 push token possession preflight, read only (9 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select '0134 applied first', coalesce((select name from staging_meta.applied where name like '0134_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0134_%') then 'OK' else 'STOP' end
union all select 'no challenge table yet', '', case when to_regclass('public.push_token_challenges') is null then 'OK' else 'STOP' end
union all select 'push is not active (nothing sent in the last day)', coalesce((select count(*)::text from push_outbox where sent_at > now() - interval '1 day'), '0') || ' sent', case when not exists (select 1 from push_outbox where sent_at > now() - interval '1 day') then 'OK' else 'STOP' end;
