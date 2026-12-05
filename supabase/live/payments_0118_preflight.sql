-- 0118 (refund backlog): READ-ONLY preflight. Every row must end in OK.
select 'P1 0106 and 0114 are applied (fee charges and reconciliation exist)',
  coalesce(to_regclass('public.fee_charges')::text, 'missing') || ', ' || coalesce(to_regprocedure('public.payment_reconciliation_health(text,interval)')::text, 'missing'),
  case when to_regclass('public.fee_charges') is not null and to_regprocedure('public.payment_reconciliation_health(text,interval)') is not null
        and to_regclass('public.platform_fault_cancellations') is not null then 'OK' else 'STOP' end
union all
select 'P2 the columns 0118 reads exist', 'fee_charges.disposition, collected, refund_due_at',
  case when (select count(*) from information_schema.columns where table_name = 'fee_charges' and column_name in ('disposition', 'collected', 'refund_due_at')) = 3 then 'OK' else 'STOP' end;
