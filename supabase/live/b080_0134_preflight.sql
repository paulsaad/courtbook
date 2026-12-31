-- 0134 lock order fixes preflight, read only (9 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select '0133 applied first', coalesce((select name from staging_meta.applied where name like '0133_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0133_%') then 'OK' else 'STOP' end
union all select 'close_club is 0007''s (no lock_courts yet)', '', case when position('lock_courts' in pg_get_functiondef('close_club(uuid, timestamptz, timestamptz, text)'::regprocedure)) = 0 then 'OK' else 'STOP' end
union all select 'lock_courts exists (0014)', '', case when to_regprocedure('lock_courts(uuid[])') is not null then 'OK' else 'STOP' end
union all select 'expire_stale_holds still callable by clients (0014 grants; 0134 revokes them)', '', case when has_function_privilege('authenticated', 'expire_stale_holds(uuid)', 'execute') then 'OK' else 'STOP' end;
