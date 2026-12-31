-- 0118 (refund backlog): READ-ONLY postcheck. Every row must end in OK.
select 'Q1 only the server key may read the backlog',
  'auth ' || has_function_privilege('authenticated', 'public.payment_refund_backlog(interval)', 'execute')::text || ', service ' || has_function_privilege('service_role', 'public.payment_refund_backlog(interval)', 'execute')::text,
  case when not has_function_privilege('authenticated', 'public.payment_refund_backlog(interval)', 'execute')
        and not has_function_privilege('anon', 'public.payment_refund_backlog(interval)', 'execute')
        and has_function_privilege('service_role', 'public.payment_refund_backlog(interval)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q2 payment_reconciliation_health is unchanged (still 0106''s five columns, server only)',
  pg_get_function_result('public.payment_reconciliation_health(text,interval)'::regprocedure),
  case when pg_get_function_result('public.payment_reconciliation_health(text,interval)'::regprocedure) not like '%refunds_overdue%'
        and not has_function_privilege('authenticated', 'public.payment_reconciliation_health(text,interval)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q3 the backlog today (information)', (select refunds_overdue || ' overdue' from payment_refund_backlog('48 hours')), 'OK';
