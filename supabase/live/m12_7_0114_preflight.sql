-- M12 follow-up (0114 MatchSlot fault, owed back visible) — PREFLIGHT. READ ONLY.
with checks(part, item, ok, detail) as (
  select 1, '0110 is applied', position('p_club, ''simulated'', v_price' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)')), '')) > 0, ''
  union all select 1, 'nothing of 0114 is here yet', to_regclass('public.platform_fault_cancellations') is null
    and to_regprocedure('admin_cancel_platform_fault(uuid,text)') is null and to_regprocedure('my_booking_money(uuid)') is null, ''
  union all select 1, 'every fee charge has a reason 0114 keeps', not exists (select 1 from fee_charges where reason is not null and reason not in
    ('club_cancelled', 'not_confirmed', 'duplicate', 'wrong_amount', 'wrong_currency', 'unmatched', 'extra_charge')), ''
  union all select 1, 'real payments still off: no real club takes fees online; no real provider configured in the database',
    not exists (select 1 from clubs where payment_mode = 'fee_online' and not is_demo)
    and coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') = 'simulated',
    coalesce((select string_agg(left(id::text, 8), ',') from clubs where payment_mode = 'fee_online' and not is_demo), '')
  union all select 2, 'money owed back now, by reason', true,
    coalesce((select string_agg(reason || '=' || n, ', ' order by reason) from (select reason, count(*) n from fee_charges where disposition = 'refund_due' group by 1) x), 'none')
)
select part, item, ok, detail from checks order by part, ok, item;
