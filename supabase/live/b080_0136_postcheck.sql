-- 0136 legacy booking RESTRICT postcheck, read only (WS8, 9 Dec; prepared, never run). Rows: item|detail|OK or STOP.
select '0136 recorded as applied', coalesce((select name from staging_meta.applied where name like '0136_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0136_%') then 'OK' else 'STOP' end
union all select 'legacy_booking_allowed() is the constant false', (select provolatile::text from pg_proc where oid = 'legacy_booking_allowed()'::regprocedure), case when not legacy_booking_allowed() and (select provolatile from pg_proc where oid = 'legacy_booking_allowed()'::regprocedure) = 'i' then 'OK' else 'STOP' end
union all select 'the setting row is gone (nothing left to reopen)', '', case when not exists (select 1 from app_settings where key = 'legacy_booking') then 'OK' else 'STOP' end
union all select 'hold_slot and book_at_desk keep their names, signatures and grants (old clients get update_required, not "function not found")', '',
  case when has_function_privilege('authenticated', 'hold_slot(uuid, uuid, timestamptz, timestamptz, uuid)', 'execute')
        and has_function_privilege('authenticated', 'book_at_desk(uuid, timestamptz, timestamptz, uuid)', 'execute') then 'OK' else 'STOP' end
union all select 'reserve_quoted still callable by players', '', case when has_function_privilege('authenticated', 'reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb)', 'execute') then 'OK' else 'STOP' end;
