-- 0135 postcheck, read only (9 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'challenge table present, row-level security on, no client role can read it', '',
  case when (select relrowsecurity from pg_class where oid = 'public.push_token_challenges'::regclass)
        and not has_table_privilege('authenticated', 'public.push_token_challenges', 'select')
        and not has_table_privilege('anon', 'public.push_token_challenges', 'select') then 'OK' else 'STOP' end
union all select 'every existing installation kept its token proven (except rows whose token had moved: F-801-B, 10 Dec)', count(*) filter (where not token_proven and disabled_reason is distinct from 'token_moved')::text || ' unproven', case when count(*) filter (where not token_proven and disabled_reason is distinct from 'token_moved') = 0 then 'OK' else 'STOP' end from push_devices
union all select 'confirm_push_token: players yes, visitors no', '',
  case when has_function_privilege('authenticated', 'confirm_push_token(uuid, text, text)', 'execute') and not has_function_privilege('anon', 'confirm_push_token(uuid, text, text)', 'execute') then 'OK' else 'STOP' end
union all select 'claim_push_work skips unproven installations', '', case when position('''unproven''' in pg_get_functiondef('claim_push_work(integer)'::regprocedure)) > 0 then 'OK' else 'STOP' end
union all select 'the outbox accepts challenges (kind v)', '', case when pg_get_constraintdef((select oid from pg_constraint where conname = 'push_outbox_kind_check')) like '%''v''%' then 'OK' else 'STOP' end
union all select 'the account lock-out covers the challenge table', '', case when exists (select 1 from pg_trigger where tgname = 'closed_account_lockout' and tgrelid = 'public.push_token_challenges'::regclass) then 'OK' else 'STOP' end
union all select 'F-801-A: the challenge ledger is present, row-level security on, no client role or the sender can touch it', '',
  case when (select relrowsecurity from pg_class where oid = 'public.push_challenge_ledger'::regclass)
        and not has_table_privilege('authenticated', 'public.push_challenge_ledger', 'select,insert,update,delete')
        and not has_table_privilege('anon', 'public.push_challenge_ledger', 'select,insert,update,delete')
        and not has_table_privilege('push_sender', 'public.push_challenge_ledger', 'select,insert,update,delete') then 'OK' else 'STOP' end
union all select 'PUSH-OFF: delivery is off', coalesce((select value from app_settings where key = 'push_delivery'), 'missing'), case when (select value from app_settings where key = 'push_delivery') = 'off' then 'OK' else 'STOP' end
union all select 'PUSH-OFF: only the owner can switch delivery (guard trigger), and claim_push_work checks the switch first', '',
  case when exists (select 1 from pg_trigger where tgname = 'app_settings_push_delivery_guard' and not tgisinternal)
        and position('push_delivery_on()' in pg_get_functiondef('claim_push_work(integer)'::regprocedure)) > 0 then 'OK' else 'STOP' end
union all select 'A1: while off, registration and confirmation are refused (push_disabled); unregister stays open', '',
  case when position('push_disabled' in pg_get_functiondef('register_push_device(uuid,text,text,text,boolean,text)'::regprocedure)) > 0
        and position('push_disabled' in pg_get_functiondef('confirm_push_token(uuid,text,text)'::regprocedure)) > 0
        and position('push_disabled' in pg_get_functiondef('forget_push_device(uuid,text)'::regprocedure)) = 0 then 'OK' else 'STOP' end;
