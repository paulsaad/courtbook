-- M12 (0110) — POSTCHECK. READ ONLY. Every row must be ok.
with checks(item, ok, detail) as (
  select 'a Model 1 hold writes a simulated payment, whatever the deployment''s provider', position('p_club, ''simulated'', v_price' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)')), '')) > 0, ''
  union all select 'hold_slot still refuses a closed account under the profile lock (the pilot''s 0093)', position('account_closed' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)')), '')) > 0, ''
  union all select 'grants: players hold; visitors do not', has_function_privilege('authenticated', 'hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)', 'execute')
    and not has_function_privilege('anon', 'hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)', 'execute'), ''
)
select item, ok, detail from checks order by ok, item;
