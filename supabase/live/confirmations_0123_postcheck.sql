-- 0123 (booking confirmations) postcheck: READ ONLY. Every row must be OK.
select 'Q1 the ledger and the baseline exist, row level security on, no table rights for players or visitors',
  concat_ws(', ', 'ledger rls ' || coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.booking_confirmations')), 'missing'),
                  'baseline rls ' || coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.confirmation_baseline')), 'missing')),
  case when (select relrowsecurity from pg_class where oid = to_regclass('public.booking_confirmations'))
        and (select relrowsecurity from pg_class where oid = to_regclass('public.confirmation_baseline'))
        and not has_table_privilege('anon', 'public.booking_confirmations', 'select,insert,update,delete')
        and not has_table_privilege('authenticated', 'public.booking_confirmations', 'select,insert,update,delete')
        and not has_table_privilege('anon', 'public.confirmation_baseline', 'select,insert,update,delete')
        and not has_table_privilege('authenticated', 'public.confirmation_baseline', 'select,insert,update,delete') then 'OK' else 'STOP' end
union all
select 'Q2 the ledger allows one row per booking (primary key on booking_id)',
  coalesce((select pg_get_constraintdef(oid) from pg_constraint where conrelid = to_regclass('public.booking_confirmations') and contype = 'p'), 'missing'),
  case when (select pg_get_constraintdef(oid) from pg_constraint where conrelid = to_regclass('public.booking_confirmations') and contype = 'p') = 'PRIMARY KEY (booking_id)' then 'OK' else 'STOP' end
union all
select 'Q3 the commit trigger is on bookings, deferred to commit, enabled',
  coalesce((select tgenabled::text || ' deferrable ' || tgdeferrable::text || ' deferred ' || tginitdeferred::text from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_confirmation'), 'missing'),
  case when exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_confirmation' and tgenabled = 'O' and tgdeferrable and tginitdeferred) then 'OK' else 'STOP' end
union all
select 'Q4 no booking in the baseline (confirmed before 0123) has a confirmation from 0123',
  (select count(*)::text from confirmation_baseline) || ' in the baseline; ' ||
  (select count(*)::text from confirmation_baseline z join booking_confirmations c using (booking_id)) || ' of them with a ledger row',
  case when not exists (select 1 from confirmation_baseline z join booking_confirmations c using (booking_id)) then 'OK' else 'STOP' end
union all
select 'Q5 nothing owed now (every confirmation since 0123 was written at commit, queued or recovered)',
  (select owed_now::text || ' owed, ' || queued_pending::text || ' queued, ' || recovered_24h::text || ' recovered in 24 h' from booking_confirmation_health()),
  case when (select owed_now from booking_confirmation_health()) = 0 then 'OK' else 'STOP' end
union all
select 'Q6 0119''s pending -> confirmed branch is gone from notify_booking_player (one writer of confirmations)',
  case when (select prosrc from pg_proc where oid = 'public.notify_booking_player()'::regprocedure) like '%booking_confirmed%' then 'still there' else 'gone' end,
  case when (select prosrc from pg_proc where oid = 'public.notify_booking_player()'::regprocedure) not like '%booking_confirmed%' then 'OK' else 'STOP' end
union all
select 'Q7 the queue delivers confirmations through the ledger; the count read recovers the caller''s own',
  concat_ws(', ', 'notice_outbox_try ' || ((select prosrc from pg_proc where oid = 'public.notice_outbox_try(notice_outbox)'::regprocedure) like '%confirm_booking_notice%')::text,
                  'deliver_my_notices ' || ((select prosrc from pg_proc where oid = 'public.deliver_my_notices()'::regprocedure) like '%recover_booking_confirmation(auth.uid())%')::text),
  case when (select prosrc from pg_proc where oid = 'public.notice_outbox_try(notice_outbox)'::regprocedure) like '%confirm_booking_notice%'
        and (select prosrc from pg_proc where oid = 'public.deliver_my_notices()'::regprocedure) like '%recover_booking_confirmation(auth.uid())%' then 'OK' else 'STOP' end
union all
select 'Q8 function rights: recovery for the worker only; the writer for nobody; the health for signed-in (admin-checked) and the worker',
  concat_ws(', ',
    'recover auth ' || has_function_privilege('authenticated', 'public.recover_booking_confirmation(uuid)', 'execute')::text,
    'recover service ' || has_function_privilege('service_role', 'public.recover_booking_confirmation(uuid)', 'execute')::text,
    'writer auth ' || has_function_privilege('authenticated', 'public.confirm_booking_notice(uuid, text)', 'execute')::text,
    'writer anon ' || has_function_privilege('anon', 'public.confirm_booking_notice(uuid, text)', 'execute')::text,
    'health anon ' || has_function_privilege('anon', 'public.booking_confirmation_health()', 'execute')::text),
  case when not has_function_privilege('authenticated', 'public.recover_booking_confirmation(uuid)', 'execute')
        and not has_function_privilege('anon', 'public.recover_booking_confirmation(uuid)', 'execute')
        and has_function_privilege('service_role', 'public.recover_booking_confirmation(uuid)', 'execute')
        and not has_function_privilege('authenticated', 'public.confirm_booking_notice(uuid, text)', 'execute')
        and not has_function_privilege('anon', 'public.confirm_booking_notice(uuid, text)', 'execute')
        and not has_function_privilege('anon', 'public.booking_confirmation_health()', 'execute') then 'OK' else 'STOP' end
union all
select 'Q9 recovery skips busy bookings (SKIP LOCKED) and bounds each lock wait (lock_timeout 100ms); no ineffective statement_timeout',
  (select array_to_string(proconfig, ' ') from pg_proc where oid = 'public.recover_booking_confirmation(uuid)'::regprocedure),
  case when (select prosrc from pg_proc where oid = 'public.recover_booking_confirmation(uuid)'::regprocedure) like '%for no key update of b skip locked%'
        and (select proconfig from pg_proc where oid = 'public.recover_booking_confirmation(uuid)'::regprocedure) @> array['lock_timeout=100ms']
        and array_to_string((select proconfig from pg_proc where oid = 'public.recover_booking_confirmation(uuid)'::regprocedure), ',') not like '%statement_timeout%' then 'OK' else 'STOP' end
union all
select 'Q10 nothing owed is silent: the missed and back-off records exist and are closed',
  concat_ws(', ', 'missed ' || (to_regclass('public.confirmation_missed') is not null)::text, 'backoff ' || (to_regclass('public.confirmation_recovery_backoff') is not null)::text),
  case when to_regclass('public.confirmation_missed') is not null and to_regclass('public.confirmation_recovery_backoff') is not null
        and not has_table_privilege('authenticated', 'public.confirmation_missed', 'select') and not has_table_privilege('authenticated', 'public.confirmation_recovery_backoff', 'select')
        and has_function_privilege('service_role', 'public.note_missed_confirmations()', 'execute')
        and not has_function_privilege('authenticated', 'public.note_missed_confirmations()', 'execute') then 'OK' else 'STOP' end;
