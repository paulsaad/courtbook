-- 0135 postcheck, read only (9 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'challenge table present, row-level security on, no client role can read it', '',
  case when (select relrowsecurity from pg_class where oid = 'public.push_token_challenges'::regclass)
        and not has_table_privilege('authenticated', 'public.push_token_challenges', 'select')
        and not has_table_privilege('anon', 'public.push_token_challenges', 'select') then 'OK' else 'STOP' end
union all select 'every existing installation kept its token proven', count(*) filter (where not token_proven)::text || ' unproven', case when count(*) filter (where not token_proven) = 0 then 'OK' else 'STOP' end from push_devices
union all select 'confirm_push_token: players yes, visitors no', '',
  case when has_function_privilege('authenticated', 'confirm_push_token(uuid, text, text)', 'execute') and not has_function_privilege('anon', 'confirm_push_token(uuid, text, text)', 'execute') then 'OK' else 'STOP' end
union all select 'claim_push_work skips unproven installations', '', case when position('''unproven''' in pg_get_functiondef('claim_push_work(integer)'::regprocedure)) > 0 then 'OK' else 'STOP' end
union all select 'the outbox accepts challenges (kind v)', '', case when pg_get_constraintdef((select oid from pg_constraint where conname = 'push_outbox_kind_check')) like '%''v''%' then 'OK' else 'STOP' end
union all select 'the account lock-out covers the challenge table', '', case when exists (select 1 from pg_trigger where tgname = 'closed_account_lockout' and tgrelid = 'public.push_token_challenges'::regclass) then 'OK' else 'STOP' end;
