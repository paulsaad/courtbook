-- 0130 postcheck, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'booking_quote and reserve_quoted present', '', case when to_regprocedure('booking_quote(uuid, timestamptz, timestamptz)') is not null and to_regprocedure('reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb)') is not null then 'OK' else 'STOP' end
union all select 'players may reserve at an accepted quote', '', case when has_function_privilege('authenticated', 'reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb)', 'execute') then 'OK' else 'STOP' end
union all select 'reserve_quoted not anonymous', '', case when not has_function_privilege('anon', 'reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb)', 'execute') then 'OK' else 'STOP' end
;
