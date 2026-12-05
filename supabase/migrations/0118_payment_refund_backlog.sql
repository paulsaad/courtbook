-- 0118 (5 Dec, payment readiness): fees owed back for too long make the reconciliation run need attention.
-- A NEW function, so 0106's payment_reconciliation_health stays exactly as it is (its callers, its grants, and the
-- re-application of 0106 in run.sh's 106a are unaffected). Re-runnable. Payments, the reconciliation schedule and real
-- refunds stay OFF: nothing calls this until the reconciliation run is scheduled (separate approval).
--   refunds_overdue    collected fees owed back (fee_charges.disposition = 'refund_due') for longer than p_overdue
--   oldest_refund_due  when the oldest fee still owed back became due
-- src/lib/payments/reconcile.ts turns refunds_overdue > 0 into the problem 'refunds_overdue' (the run answers 500 and
-- Sentry gets "payment: reconciliation run needs attention" with that code), and a failed read into
-- 'refund_backlog_unknown' (never silently skipped). Checks: supabase/live/payments_0118_*.sql. Undo: 0118_down.sql.
create or replace function payment_refund_backlog(p_overdue interval)
returns table (refunds_overdue int, oldest_refund_due timestamptz)
language sql stable security definer set search_path = public as $$
  select (select count(*) from fee_charges where disposition = 'refund_due' and collected and refund_due_at < now() - p_overdue)::int,
         (select min(refund_due_at) from fee_charges where disposition = 'refund_due' and collected);
$$;
revoke all on function payment_refund_backlog(interval) from public, anon, authenticated;
grant execute on function payment_refund_backlog(interval) to service_role;
