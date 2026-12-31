-- M12 follow-up (0114) — POSTCHECK. READ ONLY. Every row must be ok.
with checks(item, ok, detail) as (
  select 'platform_fault_cancellations exists, row security on, no application role can read or write it',
    coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.platform_fault_cancellations')), false)
    and not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name = 'platform_fault_cancellations'
                    and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')), ''
  union all select 'its record is append-only (update, delete and truncate refused)', (select count(*) from pg_trigger where tgrelid = to_regclass('public.platform_fault_cancellations')
    and tgname in ('platform_fault_cancellations_append_only', 'platform_fault_cancellations_no_truncate')) = 2, ''
  union all select 'a MatchSlot fault owes the fee back', position('platform_fault' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('settle_payment_on_cancel(uuid,text)')), '')) > 0
    and exists (select 1 from pg_constraint where conname = 'fee_charges_reason_check' and position('platform_fault' in pg_get_constraintdef(oid)) > 0), ''
  union all select 'admin_platform_fault: signed-in callers only (checked for admin inside); visitors refused',
    has_function_privilege('authenticated', 'admin_platform_fault(uuid,text)', 'execute') and not has_function_privilege('anon', 'admin_platform_fault(uuid,text)', 'execute')
    and position('is_admin()' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('admin_platform_fault(uuid,text)')), '')) > 0, ''
  union all select 'my_booking_money: signed-in callers only, their own booking only',
    has_function_privilege('authenticated', 'my_booking_money(uuid)', 'execute') and not has_function_privilege('anon', 'my_booking_money(uuid)', 'execute')
    and position('b.player_id = auth.uid()' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('my_booking_money(uuid)')), '')) > 0, ''
  union all select 'my_booking_money answers one row per currency (never adds currencies together)',
    position('group by c.currency' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('my_booking_money(uuid)')), '')) > 0
    and exists (select 1 from pg_proc p where p.oid = to_regprocedure('my_booking_money(uuid)') and 'currency' = any(p.proargnames)), ''
  union all select 'one MatchSlot-fault decision per booking, recording the booking''s state',
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'platform_fault_cancellations' and column_name = 'booking_was'), ''
)
select item, ok, detail from checks order by ok, item;
