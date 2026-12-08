-- MatchSlot read-only finance reconciliation (campaign WS4). Reads payments, payment attempts, CourtBook fee charges and
-- bookings, and lists every record that breaks a money rule. It changes nothing: run it through finance_check.sh, which
-- opens a READ ONLY transaction (any write would fail) and rolls back.
--
-- One row per finding: check | severity | subject (the record's id) | detail.
--   error   = the records contradict each other (money or a booking is wrong, or a record is missing);
--   warning = something is late (a refund owed for too long, an attempt unresolved for too long).
--
-- Variables (psql -v): stale_refund_days (default 7), stale_attempt_hours (default 48).
--
-- Checks (docs/finance/FINANCE-CHECK.md has the reasoning and the positive/negative fixtures):
--   FC01 paid payment without a valid booking         FC06 unsettled (late refund, stuck attempt, stale pending payment)
--   FC02 duplicate provider reference                 FC07 invalid booking/payment combination
--   FC03 incorrect platform fee                       FC08 missing financial record
--   FC04 duplicate refund                             FC09 unexpected state transition
--   FC05 refund exceeding what is eligible            FC10 payment state (0132): rules S and P broken, unresolved > 24 h
--   FC11 orphan charge (no attempt, no payment)        FC14 money not exact (type, cents) or a booking's fee rewritten
--   FC12 unretained success without an obligation      FC15 revenue double counted or a club credited another's money
--   FC13 currency not explicit or not consistent
-- FC11-FC15 (9 Dec, WS5) are written from the money rules, not from the functions that record money: several of them
-- are also database constraints, and the check must still see the corruption if a constraint is ever dropped.
\if :{?stale_refund_days} \else \set stale_refund_days 7 \endif
\if :{?stale_attempt_hours} \else \set stale_attempt_hours 48 \endif

with
pay as (
  select p.*, b.status::text as b_status, b.source::text as b_source, b.club_id as b_club, b.player_id as b_player,
         b.hold_expires_at as b_hold, b.id is not null as has_booking
  from payments p left join bookings b on b.id = p.booking_id
),
-- the charge a payment stands for: the one recorded on the attempt the payment names (provider_ref = attempt id)
prim as (
  select c.* from fee_charges c where c.reason is distinct from 'extra_charge' and c.attempt_id is not null
),
findings(chk, severity, subject, detail) as (
  -- ---------------------------------------------------------------- FC01 paid payment without a valid booking
  select 'FC01', 'error', p.id::text, 'payment paid, booking ' || coalesce(p.b_status, 'missing')
  from pay p where p.status = 'paid' and (not p.has_booking or p.b_status in ('pending', 'expired'))

  -- ---------------------------------------------------------------- FC02 duplicate provider reference
  union all
  select 'FC02', 'error', c.provider || ':' || c.provider_ref, count(*) || ' charges with one provider reference'
  from fee_charges c group by c.provider, c.provider_ref having count(*) > 1
  union all
  select 'FC02', 'error', a.provider || ':' || a.provider_ref, count(*) || ' attempts with one provider reference'
  from payment_attempts a where a.provider_ref is not null group by a.provider, a.provider_ref having count(*) > 1
  union all
  select 'FC02', 'error', c.id::text, 'primary charge reference differs from its attempt''s reference'
  from prim c join payment_attempts a on a.id = c.attempt_id where a.provider_ref is distinct from c.provider_ref
  union all
  select 'FC02', 'error', p.provider_ref, count(*) || ' payments name one provider reference'
  from payments p where p.provider_ref is not null and p.status in ('paid', 'refund_due', 'refunded')
  group by p.provider, p.provider_ref having count(*) > 1

  -- ---------------------------------------------------------------- FC03 incorrect platform fee
  union all
  select 'FC03', 'error', p.id::text, 'fee-only payment not exactly the fee (amount ' || p.amount_usd || ', fee ' || p.fee_usd || ', total ' || p.total_usd || ')'
  from payments p where p.kind = 'fee_only' and not (p.amount_usd = 0 and p.fee_usd > 0 and p.total_usd = p.fee_usd and p.currency = 'USD')
  union all
  select 'FC03', 'error', p.id::text, 'total ' || p.total_usd || ' is not court ' || p.amount_usd || ' + fee ' || p.fee_usd
  from payments p where p.kind = 'court_and_fee' and p.total_usd <> p.amount_usd + p.fee_usd
  union all
  select 'FC03', 'error', p.id::text, 'fee ' || p.fee_usd || ' is not a whole number of cents, or negative'
  from payments p where p.fee_usd < 0 or p.fee_usd <> round(p.fee_usd, 2)
  union all
  select 'FC03', 'error', a.id::text, 'attempt asks ' || a.amount_usd || ' ' || a.currency || ', payment is ' || p.total_usd || ' ' || p.currency
  from payment_attempts a join payments p on p.id = a.payment_id where a.amount_usd <> p.total_usd or a.currency <> p.currency
  union all
  select 'FC03', 'error', c.id::text, 'kept charge ' || c.amount || ' ' || c.currency || ', payment is ' || p.total_usd || ' ' || p.currency
  from fee_charges c join payments p on p.id = c.payment_id where c.disposition = 'kept' and (c.amount <> p.total_usd or c.currency <> p.currency)

  -- ---------------------------------------------------------------- FC04 duplicate refund
  union all
  select 'FC04', 'error', c.provider || ':' || c.refund_reference, count(*) || ' charges settled by one provider refund'
  from fee_charges c where c.refund_reference is not null group by c.provider, c.refund_reference having count(*) > 1
  union all
  select 'FC04', 'error', c.payment_id::text, count(*) || ' primary charges refunded for one payment'
  from prim c where c.disposition = 'refunded' group by c.payment_id having count(*) > 1

  -- ---------------------------------------------------------------- FC05 refund exceeding what is eligible
  union all
  select 'FC05', 'error', c.id::text, 'refunded ' || c.refund_amount || ' of a ' || c.amount || ' charge'
  from fee_charges c where c.disposition = 'refunded' and c.refund_amount is distinct from c.amount
  union all
  select 'FC05', 'error', c.id::text, 'refund recorded for money never collected (simulated)'
  from fee_charges c where c.disposition = 'refunded' and not c.collected
  union all
  select 'FC05', 'error', c.id::text, 'refund recorded for a charge kept by the rules (no reason to refund)'
  from fee_charges c where c.disposition = 'refunded' and c.reason is null
  union all
  select 'FC05', 'error', x.payment_id::text, 'refunded ' || x.refunded || ', collected ' || x.collected
  from (select payment_id, sum(refund_amount) filter (where disposition = 'refunded') refunded, sum(amount) collected
        from fee_charges where payment_id is not null group by payment_id) x
  where coalesce(x.refunded, 0) > x.collected

  -- ---------------------------------------------------------------- FC06 unsettled
  union all
  select 'FC06', 'warning', c.id::text, 'owed back for ' || date_trunc('hour', now() - c.refund_due_at) || ' (' || c.reason || ')'
  from fee_charges c where c.disposition = 'refund_due' and c.collected and c.refund_due_at < now() - make_interval(days => :stale_refund_days)
  union all
  select 'FC06', 'warning', a.id::text, 'attempt ' || a.status || ' for ' || date_trunc('hour', now() - a.created_at)
  from payment_attempts a where a.status in ('starting', 'open') and a.created_at < now() - make_interval(hours => :stale_attempt_hours)
  union all
  select 'FC06', 'error', p.id::text, 'payment still pending, booking ' || coalesce(p.b_status, 'missing')
  from pay p where p.status = 'pending' and (not p.has_booking or p.b_status not in ('pending'))
  union all
  select 'FC06', 'error', p.id::text, 'fee-only payment owed back, but no charge is owed back or refunded'
  from payments p where p.kind = 'fee_only' and p.status = 'refund_due'
    and not exists (select 1 from fee_charges c where c.payment_id = p.id and c.disposition in ('refund_due', 'refunded') and c.reason is distinct from 'extra_charge')
  union all
  select 'FC06', 'warning', p.id::text, 'court payment owed back for ' || date_trunc('hour', now() - coalesce(p.paid_at, p.created_at))
  from payments p where p.kind = 'court_and_fee' and p.status = 'refund_due' and p.collected
    and coalesce(p.paid_at, p.created_at) < now() - make_interval(days => :stale_refund_days)

  -- ---------------------------------------------------------------- FC07 invalid booking/payment combination
  union all
  select 'FC07', 'error', p.id::text, 'booking pending but payment ' || p.status
  from pay p where p.b_status = 'pending' and p.status in ('paid', 'refund_due', 'refunded')
    and not exists (select 1 from fee_charges c where c.payment_id = p.id and c.reason in ('not_confirmed', 'wrong_amount', 'wrong_currency'))
  union all
  select 'FC07', 'error', p.id::text, 'booking confirmed but fee-only payment ' || p.status
  from pay p where p.kind = 'fee_only' and p.b_status = 'confirmed' and p.status in ('pending', 'expired', 'failed')
  union all
  select 'FC07', 'error', p.id::text, 'payment on a desk booking'
  from pay p where p.b_source = 'staff'
  union all
  select 'FC07', 'error', p.booking_id::text, count(*) || ' payments for one booking'
  from payments p group by p.booking_id having count(*) > 1
  union all
  select 'FC07', 'error', p.id::text, 'payment and booking belong to different clubs'
  from pay p where p.has_booking and p.club_id <> p.b_club
  union all
  select 'FC07', 'error', p.id::text, 'payment and booking belong to different players'
  from pay p where p.b_player is not null and p.profile_id <> p.b_player
  union all
  select 'FC07', 'error', c.id::text, 'charge and its payment belong to different clubs'
  from fee_charges c join payments p on p.id = c.payment_id where c.club_id is distinct from p.club_id
  union all
  select 'FC07', 'error', c.id::text, 'charge and its attempt name different payments'
  from fee_charges c join payment_attempts a on a.id = c.attempt_id where c.payment_id is distinct from a.payment_id

  -- ---------------------------------------------------------------- FC08 missing financial record
  union all
  select 'FC08', 'error', p.id::text, 'fee-only payment paid with ' || (select count(*) from fee_charges c where c.payment_id = p.id and c.disposition = 'kept') || ' kept charges'
  from payments p where p.kind = 'fee_only' and p.status = 'paid'
    and (select count(*) from fee_charges c where c.payment_id = p.id and c.disposition = 'kept') <> 1
  union all
  select 'FC08', 'error', a.id::text, 'attempt succeeded without its charge'
  from payment_attempts a where a.status = 'succeeded' and not exists (select 1 from prim c where c.attempt_id = a.id)
  union all
  select 'FC08', 'error', c.id::text, 'charge kept but its payment is ' || p.status
  from fee_charges c join payments p on p.id = c.payment_id where c.disposition = 'kept' and p.status <> 'paid'
  union all
  select 'FC08', 'error', p.id::text, 'paid payment names attempt ' || coalesce(p.provider_ref, 'none') || ', not the attempt of its kept charge'
  from payments p join fee_charges c on c.payment_id = p.id and c.disposition = 'kept'
  where p.kind = 'fee_only' and p.provider_ref is distinct from c.attempt_id::text
  union all
  select 'FC08', 'error', p.id::text, 'payment ' || p.status || ' without the time it happened'
  from payments p where (p.status in ('paid', 'refund_due', 'refunded') and p.collected and p.paid_at is null and p.kind = 'fee_only')
                     or (p.status = 'refunded' and p.refunded_at is null)

  -- ---------------------------------------------------------------- FC09 unexpected state transition
  union all
  select 'FC09', 'error', a.id::text, 'attempt ' || a.status || ' without an end time'
  from payment_attempts a where a.status in ('succeeded', 'failed', 'expired') and a.finished_at is null
  union all
  select 'FC09', 'error', a.id::text, 'attempt succeeded as confirmed but its payment is ' || p.status
  from payment_attempts a join payments p on p.id = a.payment_id
  where a.outcome = 'confirmed' and p.status not in ('paid', 'refund_due', 'refunded')
  union all
  select 'FC09', 'error', c.id::text, 'kept charge on a booking that is ' || b.status
  from fee_charges c join payments p on p.id = c.payment_id join bookings b on b.id = p.booking_id
  where c.disposition = 'kept' and b.status in ('pending', 'expired')
  union all
  select 'FC09', 'error', c.id::text, 'owed back as ' || c.reason || ' but the booking is ' || b.status
  from fee_charges c join payments p on p.id = c.payment_id join bookings b on b.id = p.booking_id
  where c.reason in ('club_cancelled', 'platform_fault') and b.status <> 'cancelled'
  union all
  select 'FC09', 'error', c.id::text, 'refund or due time before the charge was received'
  from fee_charges c where c.refunded_at < c.received_at or c.refund_due_at < c.received_at - interval '1 second'
  union all
  select 'FC09', 'error', b.id::text, 'booking ' || b.status || ' still carries a hold deadline'
  from bookings b where b.status = 'confirmed' and b.hold_expires_at is not null
    and exists (select 1 from payments p where p.booking_id = b.id and p.kind = 'fee_only')
  union all
  select 'FC09', 'error', p.id::text, 'payment refunded but its charge is ' || c.disposition
  from payments p join prim c on c.payment_id = p.id and c.attempt_id::text = p.provider_ref
  where p.kind = 'fee_only' and p.status = 'refunded' and c.disposition <> 'refunded'
  -- ---------------------------------------------------------------- FC10 payment state (0132; skipped before it)
  -- An attempt is unresolved while provider_final_at is null. Read through to_jsonb so this file still runs on a
  -- database without the column (then FC10 finds nothing). 24 hours: payment_uncertainty_window() (D1); keep in step.
  union all
  select 'FC10', 'error', a2.id::text, 'attempt ' || a2.attempt_no || ' started while attempt ' || a1.attempt_no || ' of the same payment was unresolved'
  from payment_attempts a1 join payment_attempts a2 on a2.payment_id = a1.payment_id and a2.id <> a1.id and a2.created_at > a1.created_at
  where to_jsonb(a1) ? 'provider_final_at'
    and a2.created_at < coalesce((to_jsonb(a1)->>'provider_final_at')::timestamptz, 'infinity')
  union all
  select 'FC10', 'error', a2.id::text, 'attempt started while the same player''s attempt ' || a1.id || ' on another payment was unresolved'
  from payment_attempts a1 join payments p1 on p1.id = a1.payment_id
  join payments p2 on p2.profile_id = p1.profile_id and p2.id <> p1.id
  join payment_attempts a2 on a2.payment_id = p2.id and a2.created_at > a1.created_at
  where to_jsonb(a1) ? 'provider_final_at'
    and a2.created_at < least(coalesce((to_jsonb(a1)->>'provider_final_at')::timestamptz, 'infinity'), a1.created_at + interval '24 hours')
  union all
  select 'FC10', 'warning', a.id::text, 'attempt unresolved for ' || date_trunc('hour', now() - a.created_at)
         || ' (' || a.status || coalesce(', ' || a.end_reason, '') || '): no final answer from the provider; reconcile with its records'
  from payment_attempts a
  where to_jsonb(a) ? 'provider_final_at' and to_jsonb(a)->>'provider_final_at' is null and a.created_at < now() - interval '24 hours'

  -- ---------------------------------------------------------------- FC11 orphan charge
  union all
  select 'FC11', 'error', c.id::text, 'charge with no attempt that is not an unmatched provider record'
  from fee_charges c where c.attempt_id is null and c.reason is distinct from 'unmatched'
  union all
  select 'FC11', 'error', c.id::text, 'charge names an attempt that does not exist'
  from fee_charges c where c.attempt_id is not null and not exists (select 1 from payment_attempts a where a.id = c.attempt_id)
  union all
  select 'FC11', 'error', c.id::text, 'kept charge with no payment'
  from fee_charges c where c.disposition = 'kept' and (c.payment_id is null or not exists (select 1 from payments p where p.id = c.payment_id))

  -- ---------------------------------------------------------------- FC12 unretained success without an obligation
  -- money may be kept only for the success that confirmed the booking; every other charge is owed back or refunded
  union all
  select 'FC12', 'error', c.id::text, 'charge kept although its attempt''s outcome is ' || coalesce(a.outcome, a.status)
  from fee_charges c join payment_attempts a on a.id = c.attempt_id
  where c.disposition = 'kept' and coalesce(a.outcome, '') <> 'confirmed'
  union all
  select 'FC12', 'error', c.id::text, 'extra or unmatched charge marked kept'
  from fee_charges c where c.disposition = 'kept' and c.reason in ('extra_charge', 'unmatched')
  union all
  select 'FC12', 'error', c.id::text, 'charge neither kept nor owed back nor refunded (' || coalesce(c.disposition, 'none') || ')'
  from fee_charges c where c.disposition is null or c.disposition not in ('kept', 'refund_due', 'refunded')
     or (c.disposition <> 'kept' and c.refund_due_at is null)

  -- ---------------------------------------------------------------- FC13 currency
  union all
  select 'FC13', 'error', 'payment ' || p.id, 'currency ' || coalesce(p.currency, 'missing') || ' (only USD is supported)'
  from payments p where p.currency is distinct from 'USD'
  union all
  select 'FC13', 'error', 'attempt ' || a.id, 'currency ' || coalesce(a.currency, 'missing') || ' (only USD is supported)'
  from payment_attempts a where a.currency is distinct from 'USD'
  union all
  select 'FC13', 'error', 'booking ' || b.id, 'currency ' || coalesce(b.currency, 'missing') || ' (only USD is supported)'
  from bookings b where b.currency is distinct from 'USD'
  union all
  select 'FC13', 'error', c.id::text, 'kept charge in ' || coalesce(c.currency, 'no currency') || ' (only USD can be kept)'
  from fee_charges c where c.disposition = 'kept' and c.currency is distinct from 'USD'

  -- ---------------------------------------------------------------- FC14 exact money
  union all
  select 'FC14', 'error', table_name || '.' || column_name, 'money column is ' || data_type || coalesce('(' || numeric_precision || ',' || numeric_scale || ')', '') || ', not numeric with two decimals'
  from information_schema.columns
  where table_schema = 'public'
    and (table_name, column_name) in (('payments','amount_usd'),('payments','fee_usd'),('payments','total_usd'),('payment_attempts','amount_usd'),
                                      ('fee_charges','amount'),('fee_charges','refund_amount'),('bookings','price_usd'),('bookings','fee_usd'),('club_payouts','amount_usd'))
    and (data_type <> 'numeric' or numeric_scale is distinct from 2)
  union all
  select 'FC14', 'error', p.id::text, 'booking fee ' || b.fee_usd || ' differs from the fee its payment recorded (' || p.fee_usd || ')'
  from payments p join bookings b on b.id = p.booking_id where p.kind = 'fee_only' and b.fee_usd is distinct from p.fee_usd
  union all
  select 'FC14', 'error', b.id::text, 'booking price ' || coalesce(b.price_usd::text, 'missing') || ' is negative or missing on a live booking'
  from bookings b where b.status in ('confirmed', 'pending') and b.source <> 'staff' and (b.price_usd is null or b.price_usd < 0)

  -- ---------------------------------------------------------------- FC15 revenue
  union all
  select 'FC15', 'error', p.id::text, 'kept ' || x.kept || ' for a payment whose fee is ' || p.fee_usd || ' (counted more than once)'
  from payments p join (select payment_id, sum(amount) kept from fee_charges where disposition = 'kept' group by 1) x on x.payment_id = p.id
  where p.kind = 'fee_only' and x.kept > p.fee_usd
  union all
  select 'FC15', 'error', p.id::text, 'payment counted as revenue (paid) and as owed back or refunded at once'
  from payments p where p.status = 'paid' and exists (select 1 from prim c where c.payment_id = p.id and c.attempt_id::text = p.provider_ref and c.disposition <> 'kept')
  union all
  select 'FC15', 'error', o.id::text, 'payout to club ' || o.club_id || ' larger than the money collected for it'
  from (select club_id, min(id::text) id, sum(amount_usd) paid from club_payouts group by club_id) o
  join lateral (select coalesce(sum(p.amount_usd), 0) owed from payments p where p.club_id = o.club_id and p.status = 'paid' and p.collected and p.kind = 'court_and_fee') m on true
  where o.paid > m.owed
)
select chk as check, severity, subject, detail from findings order by chk, severity, subject;
