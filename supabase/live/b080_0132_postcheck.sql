-- 0132 postcheck, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'provider_final_at and its shape constraint', '', case when exists (select 1 from pg_constraint where conname = 'payment_attempts_final_shape' and conrelid = 'payment_attempts'::regclass) then 'OK' else 'STOP' end
union all select 'players may ask my_payment_state', '', case when has_function_privilege('authenticated', 'my_payment_state(uuid)', 'execute') then 'OK' else 'STOP' end
union all select 'my_payment_state not anonymous', '', case when not has_function_privilege('anon', 'my_payment_state(uuid)', 'execute') then 'OK' else 'STOP' end
union all select 'payment_state_for not callable by players', '', case when not has_function_privilege('authenticated', 'payment_state_for(uuid, uuid)', 'execute') then 'OK' else 'STOP' end
union all select 'record_attempt_result server only', '', case when not has_function_privilege('authenticated', 'record_attempt_result(uuid, text, text, numeric, text)', 'execute') then 'OK' else 'STOP' end
union all select 'uncertainty window', payment_uncertainty_window()::text, case when payment_uncertainty_window() = interval '24 hours' then 'OK' else 'STOP' end
union all select 'real payments off: no real club takes online fees', count(*)::text || ' real clubs fee_online', case when count(*) = 0 then 'OK' else 'STOP' end from clubs where payment_mode = 'fee_online' and not is_demo;
