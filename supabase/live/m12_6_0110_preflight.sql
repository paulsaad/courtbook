-- M12 (0110 the court price is never online) — PREFLIGHT. READ ONLY.
with checks(part, item, ok, detail) as (
  select 1, '0109 is applied', (select prorettype from pg_proc where oid = to_regprocedure('release_hold(uuid)')) = 'text'::regtype, ''
  union all select 1, 'nothing of 0110 is here yet (a Model 1 hold still takes the deployment''s provider)',
    position('p_club, ''simulated'', v_price' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)')), '')) = 0, ''
  union all select 1, 'real payments still off: no real club takes fees online; no real provider configured in the database',
    not exists (select 1 from clubs where payment_mode = 'fee_online' and not is_demo)
    and coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') = 'simulated',
    coalesce((select string_agg(left(id::text, 8), ',') from clubs where payment_mode = 'fee_online' and not is_demo), '')
  union all select 2, 'court-and-fee payments under a real provider (0110 does not change existing rows; a separate decision)',
    true, (select count(*)::text from payments where kind = 'court_and_fee' and provider <> 'simulated')
)
select part, item, ok, detail from checks order by part, ok, item;
