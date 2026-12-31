-- M12 (0108 closing accounts in the fee path) — PREFLIGHT. READ ONLY. Part 1 must be ok; part 2 is information.
with checks(part, item, ok, detail) as (
  select 1, '0107 is applied', exists (select 1 from pg_constraint where conname = 'clubs_service_fee_whole_cents'), ''
  union all select 1, 'nothing of 0108 is here yet (start_payment_attempt does not refuse a closing account)',
    position('account_closed' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('start_payment_attempt(uuid,uuid)')), '')) = 0, ''
  union all select 1, 'real payments still off: no real club takes fees online; no real provider configured in the database',
    not exists (select 1 from clubs where payment_mode = 'fee_online' and not is_demo)
    and coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') = 'simulated',
    coalesce((select string_agg(left(id::text, 8), ',') from clubs where payment_mode = 'fee_online' and not is_demo), '')
  union all select 2, 'pending fee holds whose player is closing or closed (0108 makes a late success on these owed back)',
    true, (select count(*)::text from bookings b join payments p on p.booking_id = b.id
           where b.status = 'pending' and p.kind = 'fee_only' and deletion_requested(b.player_id))
)
select part, item, ok, detail from checks order by part, ok, item;
