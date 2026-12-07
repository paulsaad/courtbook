-- Legacy booking SWITCH preflight (close the door), read only. Rows: item|detail|OK or STOP.
select '0133 applied', coalesce((select name from staging_meta.applied where name like '0133_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0133_%') then 'OK' else 'STOP' end
union all select 'the door is open now', coalesce((select value from app_settings where key = 'legacy_booking'), 'missing'), case when (select value from app_settings where key = 'legacy_booking') = 'allowed' then 'OK' else 'STOP' end
union all select 'reserve_quoted present (supported clients keep booking)', '', case when to_regprocedure('reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb)') is not null then 'OK' else 'STOP' end;
