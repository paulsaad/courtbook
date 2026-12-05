-- Booking notices health: READ ONLY. staging-db action notices_health. Counts, kinds and SQLSTATEs only (no personal data).
--   H1 STOP: a notice was LOST in the last 24 hours (it could neither be written nor queued; 0115/0119).
--   0119 only (shown as n/a before it): H3 STOP when a queued notice has waited more than 30 minutes (the retry is not
--   running or keeps failing); H4 STOP while ANY notice is escalated (10 attempts; still retried), whatever its age,
--   until it is delivered or an admin resolves it; H6 STOP when an escalated notice's admin alert is not written yet.
select 'H1 notices lost in the last 24 hours',
  coalesce((select string_agg(source || '/' || coalesce(kind, '-') || '/' || sqlstate || ' x' || n, '; ')
              from (select source, kind, sqlstate, count(*) n from notice_failures where at > now() - interval '24 hours' group by 1, 2, 3) x), 'none'),
  case when not exists (select 1 from notice_failures where at > now() - interval '24 hours') then 'OK' else 'STOP' end
union all
select 'H2 notices lost in the last 90 days (information)',
  (select count(*)::text from notice_failures), 'OK'
union all
select 'H3 queued notices waiting more than 30 minutes (0119)',
  case when to_regclass('public.notice_outbox') is null then 'n/a (0119 not applied)'
       else (xpath('/row/c/text()', query_to_xml($q$select count(*) || ' waiting; oldest ' || coalesce((extract(epoch from now() - min(created_at)) / 60)::int, 0) || ' min; over 30 min: ' || count(*) filter (where created_at < now() - interval '30 minutes') as c from notice_outbox where status = 'pending'$q$, false, true, '')))[1]::text end,
  case when to_regclass('public.notice_outbox') is null then 'OK'
       when (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from notice_outbox where status = 'pending' and created_at < now() - interval '30 minutes'$q$, false, true, '')))[1]::text = '0' then 'OK' else 'STOP' end
union all
select 'H4 escalated notices (10 attempts, still retried; deliver or resolve at /admin/notices) (0119)',
  case when to_regclass('public.notice_outbox') is null then 'n/a (0119 not applied)'
       else (xpath('/row/c/text()', query_to_xml($q$select count(*) || coalesce(' (' || string_agg(distinct kind || '/' || coalesce(last_sqlstate, '-'), ', ') || '; oldest escalated ' || min(escalated_at)::date || ')', '') as c from notice_outbox where status = 'pending' and escalated_at is not null$q$, false, true, '')))[1]::text end,
  case when to_regclass('public.notice_outbox') is null then 'OK'
       when (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from notice_outbox where status = 'pending' and escalated_at is not null$q$, false, true, '')))[1]::text = '0' then 'OK' else 'STOP' end
union all
select 'H5 queued notices in the last 30 days by outcome (information, 0119)',
  case when to_regclass('public.notice_outbox') is null then 'n/a (0119 not applied)'
       else coalesce((xpath('/row/c/text()', query_to_xml($q$select string_agg(status || ' ' || n, ', ' order by status) as c from (select status, count(*) n from notice_outbox group by 1) x$q$, false, true, '')))[1]::text, 'none') end,
  'OK'
union all
select 'H6 escalated notices whose admin alert is not written yet (0119)',
  case when to_regclass('public.notice_outbox') is null then 'n/a (0119 not applied)'
       else (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from notice_outbox where status = 'pending' and escalated_at is not null and alerted_at is null$q$, false, true, '')))[1]::text end,
  case when to_regclass('public.notice_outbox') is null then 'OK'
       when (xpath('/row/c/text()', query_to_xml($q$select count(*) as c from notice_outbox where status = 'pending' and escalated_at is not null and alerted_at is null$q$, false, true, '')))[1]::text = '0' then 'OK' else 'STOP' end;
