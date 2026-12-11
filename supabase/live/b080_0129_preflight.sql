-- 0129 availability api preflight, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select '0128 applied first', coalesce((select name from staging_meta.applied where name like '0128_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0128_%') then 'OK' else 'STOP' end
union all select 'club_day_order not there yet', '', case when to_regprocedure('club_day_order(date, sport, text, text, text)') is null then 'OK' else 'STOP' end
;
