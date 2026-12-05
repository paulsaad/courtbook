-- DRAFT (5 Dec, payment readiness): the reconciliation run also reports fees owed back for too long. NOT A MIGRATION;
-- applied nowhere. Lands with the payments activation migration set, before the reconciliation schedule is enabled.
--
-- Today payment_reconciliation_health reports unresolved attempts older than p_overdue (uncertain payments) and open
-- reconciliation issues. A fee owed back (fee_charges.disposition = 'refund_due', collected) is listed on the admin
-- Payments page, but nothing tells anyone when it waits too long. This adds two columns, computed with the same age:
--   refunds_overdue    collected fees owed back for longer than p_overdue (48 hours in the run)
--   oldest_refund_due  when the oldest of them became due
-- The run (src/lib/payments/reconcile.ts) turns refunds_overdue > 0 into the problem code 'refunds_overdue': the run
-- answers 500 and Sentry gets the fixed message "payment: reconciliation run needs attention" with that code.
-- Same signature (arguments), same grants (service role only), same columns first.

drop function if exists payment_reconciliation_health(text, interval);
create function payment_reconciliation_health(p_provider text, p_overdue interval)
returns table (other_provider_attempts int, overdue_attempts int, oldest_unresolved timestamptz, open_issues int,
               reconciled_until timestamptz, refunds_overdue int, oldest_refund_due timestamptz)
language sql stable security definer set search_path = public as $$
  select
    (select count(*) from payment_attempts
      where provider <> p_provider and (status in ('starting', 'open') or created_at > now() - p_overdue))::int,
    (select count(*) from payment_attempts where status in ('starting', 'open') and created_at < now() - p_overdue)::int,
    (select min(created_at) from payment_attempts where status in ('starting', 'open')),
    (select count(*) from payment_reconciliation_issues where resolved_at is null)::int,
    (select r.reconciled_until from payment_reconciliation r where r.provider = p_provider),
    (select count(*) from fee_charges where disposition = 'refund_due' and collected and refund_due_at < now() - p_overdue)::int,
    (select min(refund_due_at) from fee_charges where disposition = 'refund_due' and collected);
$$;
revoke all on function payment_reconciliation_health(text, interval) from public, anon, authenticated;
grant execute on function payment_reconciliation_health(text, interval) to service_role;
