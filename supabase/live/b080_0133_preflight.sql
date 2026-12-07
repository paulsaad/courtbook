-- 0133 legacy booking expand preflight, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select '0132 applied first', coalesce((select name from staging_meta.applied where name like '0132_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0132_%') then 'OK' else 'STOP' end
union all select 'hold_slot_core not there yet', '', case when to_regprocedure('hold_slot_core(uuid, uuid, timestamptz, timestamptz, uuid)') is null then 'OK' else 'STOP' end
union all select 'no legacy_booking setting yet', '', case when not exists (select 1 from app_settings where key = 'legacy_booking') then 'OK' else 'STOP' end
union all select 'real payments off: no real club takes online fees', count(*)::text || ' real clubs fee_online', case when count(*) = 0 then 'OK' else 'STOP' end from clubs where payment_mode = 'fee_online' and not is_demo;
