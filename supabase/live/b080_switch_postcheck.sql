-- Legacy booking SWITCH postcheck, read only. Rows: item|detail|OK or STOP.
select 'the door is closed', coalesce((select value from app_settings where key = 'legacy_booking'), 'missing'), case when (select value from app_settings where key = 'legacy_booking') = 'refused' then 'OK' else 'STOP' end
union all select 'legacy_booking_allowed() says false', '', case when not legacy_booking_allowed() then 'OK' else 'STOP' end;
