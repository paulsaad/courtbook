-- M12 (0107 service fee in whole cents) — PREFLIGHT. READ ONLY: one SELECT, changes nothing.
-- Part 1 rows must all be ok before applying 0107; part 2 is information.
with checks(part, item, ok, detail) as (
  select 1, '0106 is applied (payment reconciliation)', to_regclass('public.payment_reconciliation') is not null, ''
  union all select 1, 'nothing of 0107 is here yet (no whole-cents check on clubs)',
    not exists (select 1 from pg_constraint where conname = 'clubs_service_fee_whole_cents'), ''
  union all select 1, 'every club fee is already whole cents and below 10000 (the new check cannot fail)',
    not exists (select 1 from clubs where service_fee_usd <> round(service_fee_usd, 2) or service_fee_usd >= 10000),
    coalesce((select string_agg(left(id::text, 8), ',') from clubs where service_fee_usd <> round(service_fee_usd, 2) or service_fee_usd >= 10000), '')
  union all select 1, 'no view depends on clubs.service_fee_usd (the type change rewrites nothing)',
    not exists (select 1 from pg_depend d join pg_rewrite r on r.oid = d.objid join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
                where d.refobjid = 'public.clubs'::regclass and a.attname = 'service_fee_usd'), ''
  union all select 1, 'real payments still off: no real club takes fees online; no real provider configured in the database',
    not exists (select 1 from clubs where payment_mode = 'fee_online' and not is_demo)
    and coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') = 'simulated',
    coalesce((select string_agg(left(id::text, 8), ',') from clubs where payment_mode = 'fee_online' and not is_demo), '')
  union all select 2, 'club fees in use', true, coalesce((select string_agg(distinct service_fee_usd::text, ',') from clubs), 'none')
)
select part, item, ok, detail from checks order by part, ok, item;
