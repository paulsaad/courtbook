-- MatchSlot finance report (9 Dec, WS5): a readable summary for the people who reconcile money, read-only. It states
-- what the records say; it does not judge them (finance_check.sql does). Run through finance_report.sh.
-- Period: the last 30 days (fees received, bookings played); the refund queue and unknown outcomes: whatever their age.
\pset footer off
\echo '== 1. CourtBook booking fees collected online (fee_charges), received in the period'
select coalesce(c.provider, '-') as provider,
       case when c.collected then 'real' else 'simulated' end as money,
       count(*) as charges,
       sum(c.amount) filter (where c.disposition = 'kept') as kept_usd,
       sum(c.amount) filter (where c.disposition = 'refund_due') as owed_back_usd,
       sum(c.refund_amount) filter (where c.disposition = 'refunded') as refunded_usd,
       sum(c.amount) as received_usd
from fee_charges c
where c.received_at >= now() - interval '30 days'
group by 1, 2 order by 1, 2;
\echo '== 2. Owed back now (whatever the period): the refund queue'
select coalesce(c.reason, '-') as reason, count(*) as charges, sum(c.amount) as usd,
       date_trunc('hour', now() - min(c.refund_due_at)) as oldest
from fee_charges c where c.disposition = 'refund_due' and c.collected group by 1 order by 1;
\echo '== 3. By club: bookings in the period and the money recorded for them'
select cl.name as club,
       count(*) filter (where b.status in ('confirmed', 'no_show')) as booked,
       count(*) filter (where b.status = 'cancelled') as cancelled,
       sum(b.price_usd) filter (where b.status in ('confirmed', 'no_show')) as court_price_usd,
       (select coalesce(sum(c.amount), 0) from fee_charges c where c.club_id = cl.id and c.disposition = 'kept' and c.received_at >= now() - interval '30 days') as fees_kept_usd,
       (select coalesce(sum(p.amount_usd), 0) from payments p where p.club_id = cl.id and p.kind = 'court_and_fee' and p.status = 'paid' and p.collected) as court_money_collected_online_usd,
       (select coalesce(sum(o.amount_usd), 0) from club_payouts o where o.club_id = cl.id) as paid_out_usd
from clubs cl left join bookings b on b.club_id = cl.id and b.start_at >= now() - interval '30 days' and b.start_at < now()
group by cl.id, cl.name order by cl.name;
\echo '== 4. Payments whose outcome is not known (provider not answered)'
select a.provider, a.status, coalesce(a.end_reason, '-') as end_reason, count(*) as attempts,
       date_trunc('hour', now() - min(a.created_at)) as oldest
from payment_attempts a where a.provider_final_at is null group by 1, 2, 3 order by 1, 2;
\echo '== 5. Reconciliation issues still open'
select code, count(*) as issues, sum(amount) as usd from payment_reconciliation_issues where resolved_at is null group by 1 order by 1;
