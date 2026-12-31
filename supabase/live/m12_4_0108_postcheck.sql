-- M12 (0108) — POSTCHECK. READ ONLY. Every row must be ok.
with checks(item, ok, detail) as (
  select 'start_payment_attempt refuses a closing account', position('deletion_requested(v_player)' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('start_payment_attempt(uuid,uuid)')), '')) > 0, ''
  union all select 'record_attempt_result never confirms a closing account''s hold', position('deletion_requested(b.player_id)' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('record_attempt_result(uuid,text,text,numeric,text)')), '')) > 0, ''
  union all select 'grants unchanged: players start attempts; only the server records results',
    has_function_privilege('authenticated', 'start_payment_attempt(uuid,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'record_attempt_result(uuid,text,text,numeric,text)', 'execute')
    and not has_function_privilege('anon', 'start_payment_attempt(uuid,uuid)', 'execute'), ''
)
select item, ok, detail from checks order by ok, item;
