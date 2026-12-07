-- The simulator's second auditor: MatchSlot's records against what the simulated provider actually did (WS1).
-- Read-only. One row per finding: check | severity | subject | detail. :strict = 1 after a settle (sweep +
-- reconciliation): then every charge the provider took must be recorded, and the money must balance.
\if :{?strict} \else \set strict 0 \endif
with f(chk, severity, subject, detail) as (
  -- PV1 money recorded that the provider never took (or took with another amount or currency)
  select 'PV1', 'error', c.provider_ref, 'recorded ' || c.amount || ' ' || c.currency || ', provider ' || coalesce(g.amount || ' ' || g.currency, 'has no such charge')
  from fee_charges c left join paysim.charges g on g.ref = c.provider_ref
  where c.provider = 'whish' and (g.ref is null or g.amount <> c.amount or g.currency <> c.currency)
  union all
  -- PV2 a refund recorded that the provider never paid (wrong reference, charge or amount)
  select 'PV2', 'error', c.provider_ref, 'refund ' || c.refund_reference || ' recorded, provider ' || coalesce('refunded ' || r.charge_ref || ' ' || r.amount, 'has no such refund')
  from fee_charges c left join paysim.refunds r on r.ref = c.refund_reference
  where c.provider = 'whish' and c.disposition = 'refunded' and (r.ref is null or r.charge_ref <> c.provider_ref or r.amount <> c.refund_amount)
  union all
  -- PV3 the provider paid one charge back more than once (money out twice): only one can ever be recorded
  select 'PV3', 'error', r.charge_ref, count(*) || ' provider refunds for one charge'
  from paysim.refunds r group by r.charge_ref having count(*) > 1
  union all
  -- PV4 (strict) every charge the provider took is recorded exactly once
  select 'PV4', 'error', g.ref, 'provider charge recorded ' || (select count(*) from fee_charges c where c.provider = 'whish' and c.provider_ref = g.ref) || ' times'
  from paysim.charges g where :strict = 1 and (select count(*) from fee_charges c where c.provider = 'whish' and c.provider_ref = g.ref) <> 1
  union all
  -- PV5 (strict) a refund the provider paid that MatchSlot has not recorded (the admin still has to record it)
  select 'PV5', 'warning', r.ref, 'provider refund of ' || r.charge_ref || ' not recorded'
  from paysim.refunds r where :strict = 1 and not exists (select 1 from fee_charges c where c.provider = 'whish' and c.refund_reference = r.ref)
  union all
  -- PV6 (strict) conservation: what the provider holds = what MatchSlot records as collected minus recorded refunds,
  -- plus refunds the provider paid that are not recorded yet (PV5)
  select 'PV6', 'error', 'balance', 'provider net ' || pn || ', records net ' || rn || ', unrecorded refunds ' || ur
  from (select (select coalesce(sum(amount), 0) from paysim.charges) - (select coalesce(sum(amount), 0) from paysim.refunds) pn,
               (select coalesce(sum(amount), 0) from fee_charges where provider = 'whish')
             - (select coalesce(sum(refund_amount), 0) from fee_charges where provider = 'whish' and disposition = 'refunded') rn,
               (select coalesce(sum(r.amount), 0) from paysim.refunds r
                where not exists (select 1 from fee_charges c where c.provider = 'whish' and c.refund_reference = r.ref)) ur) x
  where :strict = 1 and pn <> rn - ur
)
select chk, severity, subject, detail from f order by chk, subject;
