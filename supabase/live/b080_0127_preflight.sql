-- 0127 booking cutoff snapshot preflight, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select '0126 applied first', coalesce((select name from staging_meta.applied where name like '0126_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0126_%') then 'OK' else 'STOP' end
union all select 'bookings.cancel_cutoff_hours not there yet', '', case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'cancel_cutoff_hours') then 'OK' else 'STOP' end
union all select 'every club has a cutoff', count(*)::text || ' clubs', case when count(*) filter (where cancel_cutoff_hours is null) = 0 then 'OK' else 'STOP' end from clubs;
