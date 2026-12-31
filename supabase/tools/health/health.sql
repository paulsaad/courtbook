-- MatchSlot operational health (campaign WS9). READ-ONLY: run through health.sh (a READ ONLY transaction, then
-- rollback); it creates nothing, not even temporary objects. One row per check: area | check | status | value | detail.
--   fail = something is wrong now (data broken, or a queue stuck past its limit): act today.
--   warn = something is late or unusual: look at it.
--   n/a  = the feature is not in this database (an older migration level).
-- It reuses the health functions the migrations provide (booking_confirmation_health, push_health,
-- payment_reconciliation_health, payment_refund_backlog). Parts whose tables do not exist are skipped by psql (\if).
select to_regproc('public.payment_refund_backlog') is not null as has_refunds,
       to_regproc('public.payment_reconciliation_health') is not null as has_recon,
       to_regproc('public.booking_confirmation_health') is not null as has_conf,
       to_regclass('public.notice_outbox') is not null as has_notices,
       to_regproc('public.push_health') is not null as has_push,
       to_regclass('public.deletion_worker') is not null as has_delworker,
       to_regclass('public.player_photo_pending') is not null as has_photos,
       to_regclass('public.staff_book_requests') is not null as has_sbr,
       coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated') as provider \gset
with markers(mig, ok) as (values
  ('0105', to_regclass('public.fee_charges') is not null),
  ('0106', to_regclass('public.payment_reconciliation_issues') is not null),
  ('0114', to_regclass('public.platform_fault_cancellations') is not null),
  ('0118', to_regproc('public.payment_refund_backlog') is not null),
  ('0121', to_regproc('public.assign_message_seq') is not null),
  ('0123', to_regclass('public.booking_confirmations') is not null),
  ('0124', to_regclass('public.push_outbox') is not null),
  ('0125', to_regproc('public.my_booking') is not null),
  ('0126', exists (select 1 from pg_policies where tablename = 'bookings' and policyname = 'bookings: read own')),
  ('0127', exists (select 1 from information_schema.columns where table_name = 'bookings' and column_name = 'cancel_cutoff_source')),
  ('0128', to_regclass('public.staff_book_requests') is not null),
  ('0129', to_regproc('public.club_slots') is not null)),
hc(area, chk, status, value, detail) as (
  -- ---------------------------------------------------------------- migration state
  select 'migrations', 'newest applied', 'ok', coalesce(max(mig) filter (where ok), 'none'), 'markers 0105–0129; 0127–0129 are proposals' from markers
  union all
  select 'migrations', 'no gap', case when g is null then 'ok' else 'fail' end, coalesce(g, 'none'), 'a migration missing below one that is applied'
    from (select string_agg(a.mig, ',') g from markers a where not a.ok and exists (select 1 from markers b where b.mig > a.mig and b.ok)) x
  -- ---------------------------------------------------------------- bookings
  union all
  select 'bookings', 'double booked courts', case when n > 0 then 'fail' else 'ok' end, n::text, 'live bookings or holds overlapping on one court'
    from (select count(*) n from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
          where a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending')
            and (a.status = 'confirmed' or a.hold_expires_at > now()) and (b.status = 'confirmed' or b.hold_expires_at > now())) x
  union all
  select 'bookings', 'booked over a block', case when n > 0 then 'fail' else 'ok' end, n::text, 'confirmed bookings overlapping a block'
    from (select count(*) n from bookings b join blocks x on x.court_id = b.court_id and x.period && b.period where b.status = 'confirmed') x
  union all
  select 'bookings', 'future bookings on inactive courts', case when n > 0 then 'warn' else 'ok' end, n::text, 'confirmed, not started, court switched off'
    from (select count(*) n from bookings b join courts k on k.id = b.court_id where b.status = 'confirmed' and b.start_at > now() and not k.active) x
  -- ---------------------------------------------------------------- cleanup
  union all
  select 'cleanup', 'expired holds not yet ended', case when n > 500 then 'warn' else 'ok' end, n::text, 'past their deadline over an hour (ended lazily; counted)'
    from (select count(*) n from bookings where status = 'pending' and hold_expires_at < now() - interval '1 hour') x
\if :has_sbr
  union all
  select 'cleanup', 'old desk request ids', case when n > 10000 then 'warn' else 'ok' end, n::text, 'past the 7-day retention (tidied 20 per desk booking)'
    from (select count(*) n from staff_book_requests where created_at < now() - interval '8 days' and requested_start < now() - interval '1 day') x
\endif
  -- ---------------------------------------------------------------- finance queues (the full check: finance_check.sql)
\if :has_refunds
  union all
  select 'finance', 'refunds overdue (7 days)', case when r.refunds_overdue > 0 then 'warn' else 'ok' end, r.refunds_overdue::text, coalesce('oldest owed since ' || r.oldest_refund_due::date, '')
    from payment_refund_backlog('7 days') r
\endif
\if :has_recon
  union all
  select 'finance', 'attempts unresolved over 48 h', case when r.overdue_attempts > 0 then 'warn' else 'ok' end, r.overdue_attempts::text, coalesce('oldest ' || r.oldest_unresolved::date, '')
    from payment_reconciliation_health(:'provider', '48 hours') r
  union all
  select 'finance', 'open reconciliation issues', case when r.open_issues > 0 then 'warn' else 'ok' end, r.open_issues::text, 'charges a person must look at'
    from payment_reconciliation_health(:'provider', '48 hours') r
\endif
  -- ---------------------------------------------------------------- booking confirmations (0123)
\if :has_conf
  union all select 'confirmations', 'owed now', case when r.owed_now > 0 then 'warn' else 'ok' end, r.owed_now::text, 'confirmed bookings whose notice is not written yet' from booking_confirmation_health() r
  union all select 'confirmations', 'missed in 7 days', case when r.missed_7d > 0 then 'fail' else 'ok' end, r.missed_7d::text, 'a player never told of a booking' from booking_confirmation_health() r
  union all select 'confirmations', 'backing off', case when r.backing_off > 0 then 'warn' else 'ok' end, r.backing_off::text, 'recovery retrying' from booking_confirmation_health() r
\endif
  -- ---------------------------------------------------------------- notice queue
\if :has_notices
  union all
  select 'notices', 'waiting over 15 min', case when n > 0 then 'warn' else 'ok' end, n::text, 'notices not yet delivered to the bell'
    from (select count(*) n from notice_outbox where done_at is null and resolution is null and escalated_at is null and created_at < now() - interval '15 minutes') x
  union all
  select 'notices', 'escalated, unresolved', case when n > 0 then 'fail' else 'ok' end, n::text, 'given up after retries; a person must resolve'
    from (select count(*) n from notice_outbox where escalated_at is not null and resolution is null) x
\endif
  -- ---------------------------------------------------------------- push readiness (0124; push is NOT enabled anywhere)
\if :has_push
  union all select 'push', 'unsent over 2 min', case when r.unsent_2min > 0 then 'warn' else 'ok' end, r.unsent_2min::text, 'push is not enabled: expected 0' from push_health() r
  union all select 'push', 'failed in 24 h', case when r.failed_24h > 0 then 'warn' else 'ok' end, r.failed_24h::text, '' from push_health() r
  union all select 'push', 'events waiting', case when r.events_waiting > 5000 then 'warn' else 'ok' end, r.events_waiting::text, 'waiting for the push worker (none runs until push is enabled)' from push_health() r
  union all select 'push', 'devices registered', 'ok', (select count(*) from push_devices)::text, 'information'
\endif
  -- ---------------------------------------------------------------- account deletion backlog
  union all
  select 'deletions', 'requests older than 24 h', case when n > 0 then 'warn' else 'ok' end, n::text, 'not cancelled, data not yet removed'
    from (select count(*) n from account_deletions where status in ('requested', 'closing', 'closed') and data_removed_at is null and requested_at < now() - interval '24 hours') x
  union all
  select 'deletions', 'stuck after retries', case when n > 0 then 'fail' else 'ok' end, n::text, 'failed 3+ times and overdue'
    from (select count(*) n from account_deletions where attempts >= 3 and next_attempt_at < now() and data_removed_at is null and status <> 'cancelled') x
\if :has_delworker
  union all
  select 'deletions', 'worker last run', case when exists (select 1 from account_deletions where data_removed_at is null and status in ('closing', 'closed'))
                                           and coalesce((select max(last_run_at) from deletion_worker), 'epoch') < now() - interval '1 day' then 'warn' else 'ok' end,
         coalesce((select max(last_run_at)::text from deletion_worker), 'never'), 'matters only while deletions wait'
\endif
  -- ---------------------------------------------------------------- photo screening (photo uploads are NOT enabled anywhere)
\if :has_photos
  union all
  select 'screening', 'photos waiting over 24 h', case when n > 0 then 'warn' else 'ok' end, n::text, 'uploaded, not yet decided'
    from (select count(*) n from player_photo_pending where uploaded_at < now() - interval '24 hours') x
\endif
)
select area, chk, status, value, detail from hc;
