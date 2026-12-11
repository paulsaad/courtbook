-- 0123 (booking confirmations) preflight: READ ONLY. Every row must be OK (STOP = do not apply).
select 'P1 nothing of 0123 is here yet',
  coalesce(nullif(concat_ws(', ',
    case when to_regclass('public.booking_confirmations') is not null then 'booking_confirmations' end,
    case when to_regclass('public.confirmation_baseline') is not null then 'confirmation_baseline' end,
    case when to_regprocedure('public.recover_booking_confirmation(uuid)') is not null then 'recover_booking_confirmation' end,
    case when exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_confirmation') then 'bookings_confirmation' end), ''), 'none'),
  case when to_regclass('public.booking_confirmations') is null and to_regclass('public.confirmation_baseline') is null
        and to_regprocedure('public.recover_booking_confirmation(uuid)') is null
        and not exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_confirmation') then 'OK' else 'STOP' end
union all
select 'P2 what 0123 builds on is here (0119 queue and delivery, 0121 notices, 0115 failures, account closing)',
  concat_ws(', ',
    'notice_outbox ' || (to_regclass('public.notice_outbox') is not null)::text,
    'deliver_pending_notices ' || (to_regprocedure('public.deliver_pending_notices(integer, uuid)') is not null)::text,
    'put_booking_notice ' || (to_regprocedure('public.put_booking_notice(uuid, text, uuid, uuid, text)') is not null)::text,
    'record_notice_failure ' || (to_regprocedure('public.record_notice_failure(text, text, text)') is not null)::text,
    'account_deletions ' || (to_regclass('public.account_deletions') is not null)::text),
  case when to_regclass('public.notice_outbox') is not null and to_regprocedure('public.deliver_pending_notices(integer, uuid)') is not null
        and to_regprocedure('public.put_booking_notice(uuid, text, uuid, uuid, text)') is not null
        and to_regprocedure('public.record_notice_failure(text, text, text)') is not null
        and to_regclass('public.account_deletions') is not null then 'OK' else 'STOP' end
union all
select 'P3 the queue accepts a booking confirmation (notice_outbox kind check)',
  coalesce((select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.notice_outbox'::regclass and pg_get_constraintdef(oid) like '%booking_confirmed%' limit 1), 'missing'),
  case when exists (select 1 from pg_constraint where conrelid = 'public.notice_outbox'::regclass and pg_get_constraintdef(oid) like '%booking_confirmed%') then 'OK' else 'STOP' end
union all
select 'P4 notify_booking_player is 0119''s (it still writes the pending -> confirmed notice that 0123 takes over)',
  case when (select prosrc from pg_proc where oid = 'public.notify_booking_player()'::regprocedure) like '%booking_confirmed%' then 'has the branch' else 'no branch' end,
  case when (select prosrc from pg_proc where oid = 'public.notify_booking_player()'::regprocedure) like '%booking_confirmed%' then 'OK' else 'STOP' end
union all
select 'P5 confirmed bookings that will go into the baseline (never notified) (information)',
  (select count(*)::text || ' (' || count(*) filter (where start_at > now())::text || ' upcoming)' from bookings where status = 'confirmed'), 'OK'
union all
select 'P6 holds waiting for payment: each gets ONE confirmation when paid (information)',
  (select count(*)::text from bookings where status = 'pending'), 'OK'
union all
select 'P7 confirmations waiting in the queue: delivered by 0123''s path, through the ledger (information)',
  (select count(*)::text from notice_outbox where source = 'booking' and kind = 'booking_confirmed' and status = 'pending'), 'OK'
union all
select 'P8 no session is holding the bookings table in a way the migration''s short lock would wait on for long (information)',
  (select count(*)::text || ' transaction(s) open over 60 s' from pg_stat_activity where xact_start < now() - interval '60 seconds' and state <> 'idle' and datname = current_database()), 'OK';
