-- M12 (0109 late charges, release answer, club-cancel actor) — PREFLIGHT. READ ONLY.
with checks(part, item, ok, detail) as (
  select 1, '0108 is applied', position('deletion_requested(v_player)' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('start_payment_attempt(uuid,uuid)')), '')) > 0, ''
  union all select 1, 'nothing of 0109 is here yet (no hold_deadline, end_reason, club_cancel_by; release_hold answers nothing)',
    not exists (select 1 from information_schema.columns where table_schema = 'public' and
                ((table_name = 'payment_attempts' and column_name in ('hold_deadline', 'end_reason')) or (table_name = 'fee_charges' and column_name in ('club_cancel_by', 'club_cancel_at'))))
    and (select prorettype from pg_proc where oid = to_regprocedure('release_hold(uuid)')) = 'void'::regtype, ''
  union all select 1, 'every attempt is in a status 0109 knows', not exists (select 1 from payment_attempts where status not in ('starting', 'open', 'succeeded', 'failed', 'expired', 'late')),
    coalesce((select string_agg(distinct status, ',') from payment_attempts where status not in ('starting', 'open', 'succeeded', 'failed', 'expired', 'late')), '')
  union all select 1, 'real payments still off: no real club takes fees online; no real provider configured in the database',
    not exists (select 1 from clubs where payment_mode = 'fee_online' and not is_demo)
    and coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') = 'simulated',
    coalesce((select string_agg(left(id::text, 8), ',') from clubs where payment_mode = 'fee_online' and not is_demo), '')
  union all select 2, 'unresolved attempts now (0109 bounds them by the hold''s own expiry: no deadline was recorded before it)',
    true, (select count(*)::text from payment_attempts where status in ('starting', 'open'))
  union all select 2, 'closed attempts that 0109 labels (failed → provider_failed, expired → unknown_timeout)',
    true, (select count(*)::text from payment_attempts where status in ('failed', 'expired'))
)
select part, item, ok, detail from checks order by part, ok, item;
