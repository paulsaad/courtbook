-- M12 (0107) — POSTCHECK. READ ONLY. Every row must be ok.
with checks(item, ok, detail) as (
  select 'clubs.service_fee_usd is plain numeric', (select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'public.clubs'::regclass and attname = 'service_fee_usd') = 'numeric', ''
  union all select 'the whole-cents check exists and is validated',
    exists (select 1 from pg_constraint where conname = 'clubs_service_fee_whole_cents' and convalidated), ''
  union all select 'real payments still off', not exists (select 1 from clubs where payment_mode = 'fee_online' and not is_demo)
    and coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') = 'simulated', ''
)
select item, ok, detail from checks order by ok, item;
