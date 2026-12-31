-- 0130 price acceptance preflight, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select '0129 applied first', coalesce((select name from staging_meta.applied where name like '0129_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0129_%') then 'OK' else 'STOP' end
union all select 'reserve_quoted not there yet', '', case when to_regprocedure('reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb)') is null then 'OK' else 'STOP' end
;
