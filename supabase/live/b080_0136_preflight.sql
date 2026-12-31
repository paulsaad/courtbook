-- 0136 legacy booking RESTRICT preflight, read only (WS8, 9 Dec; prepared, never run). Rows: item|detail|OK or STOP.
-- 0136 is staged (supabase/staged/): no workflow can apply it until it moves into supabase/migrations/ in its own PR.
-- The observation period after the switch (docs/release/0136-TRANSITION-9DEC.md, gate R2) is a human gate: not here.
select '0133 applied', coalesce((select name from staging_meta.applied where name like '0133_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0133_%') then 'OK' else 'STOP' end
union all select '0136 not applied yet', coalesce((select name from staging_meta.applied where name like '0136_%'), ''), case when not exists (select 1 from staging_meta.applied where name like '0136_%') then 'OK' else 'STOP' end
union all select 'the switch is closed (legacy_booking = refused)', coalesce((select value from app_settings where key = 'legacy_booking'), 'missing'), case when (select value from app_settings where key = 'legacy_booking') = 'refused' then 'OK' else 'STOP' end
union all select 'legacy_booking_allowed() says false now', '', case when not legacy_booking_allowed() then 'OK' else 'STOP' end
union all select 'reserve_quoted present and callable by players', '', case when has_function_privilege('authenticated', 'reserve_quoted(uuid, timestamptz, timestamptz, uuid, jsonb)', 'execute') then 'OK' else 'STOP' end
union all select 'the cores exist and no client role can call them', '', case when to_regprocedure('hold_slot_core(uuid, uuid, timestamptz, timestamptz, uuid)') is not null and to_regprocedure('book_at_desk_core(uuid, timestamptz, timestamptz, uuid)') is not null
       and not has_function_privilege('authenticated', 'hold_slot_core(uuid, uuid, timestamptz, timestamptz, uuid)', 'execute')
       and not has_function_privilege('authenticated', 'book_at_desk_core(uuid, timestamptz, timestamptz, uuid)', 'execute') then 'OK' else 'STOP' end
union all select 'the owner-only guard on the setting is in place', '', case when exists (select 1 from pg_trigger where tgname = 'app_settings_legacy_booking_guard' and not tgisinternal) then 'OK' else 'STOP' end
union all select 'no hold still pending from before the switch', count(*)::text || ' pending holds', case when count(*) = 0 then 'OK' else 'STOP' end
  from bookings where status = 'pending' and hold_expires_at > now();
