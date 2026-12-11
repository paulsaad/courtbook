-- 0127 postcheck, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'bookings.cancel_cutoff_hours and its source', '', case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name in ('cancel_cutoff_hours', 'cancel_cutoff_source')) = 2 then 'OK' else 'STOP' end
union all select 'the cutoff is recorded on new bookings (trigger)', '', case when exists (select 1 from pg_trigger where tgrelid = 'bookings'::regclass and tgfoid = 'bookings_record_cutoff()'::regprocedure) then 'OK' else 'STOP' end
union all select 'players may still cancel', '', case when has_function_privilege('authenticated', 'cancel_booking(uuid, boolean)', 'execute') then 'OK' else 'STOP' end
;
