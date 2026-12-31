-- M12 (0109) — POSTCHECK. READ ONLY. Every row must be ok.
with checks(item, ok, detail) as (
  select 'every closed attempt says why it ended', not exists (select 1 from payment_attempts where status in ('failed', 'expired') and end_reason is null), ''
  union all select 'the end-reason and club-cancel shape checks exist', (select count(*) from pg_constraint where conname in ('payment_attempts_end_reason_check', 'payment_attempts_end_reason_terminal', 'fee_charges_club_cancel_shape')) = 3, ''
  union all select 'the club-cancel record is immutable (trigger on fee_charges)', exists (select 1 from pg_trigger where tgname = 'fee_charges_club_cancel_immutable' and not tgisinternal), ''
  union all select 'release_hold answers what happened (text)', (select prorettype from pg_proc where oid = to_regprocedure('release_hold(uuid)')) = 'text'::regtype, ''
  union all select 'a new attempt records its deadline', position('hold_deadline' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('start_payment_attempt(uuid,uuid)')), '')) > 0, ''
  union all select 'grants: players start attempts and release holds; results, reconciliation and abandoning are server only',
    has_function_privilege('authenticated', 'release_hold(uuid)', 'execute') and not has_function_privilege('anon', 'release_hold(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'record_attempt_result(uuid,text,text,numeric,text)', 'execute')
    and not has_function_privilege('authenticated', 'reconcile_provider_charge(text,text,text,numeric,text)', 'execute')
    and not has_function_privilege('authenticated', 'abandon_payment_attempt(uuid,text)', 'execute'), ''
)
select item, ok, detail from checks order by ok, item;
