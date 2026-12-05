-- 0116 (coach reports): READ-ONLY preflight. Every row must end in OK; any STOP: do not apply, report it.
select 'P1 report_content is exactly 0074''s (the version 0116 was written against)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'report_content' and pronamespace = 'public'::regnamespace), 'missing'),
  case when (select md5(prosrc) from pg_proc where proname = 'report_content' and pronamespace = 'public'::regnamespace)
            = '3c29c7233f1606672a2c835c8a28e4eb' then 'OK' else 'STOP' end
union all
select 'P2 reports accept exactly message, player, game, feedback today',
  coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'reports_target_kind_check'), 'missing'),
  case when (select pg_get_constraintdef(oid) from pg_constraint where conname = 'reports_target_kind_check') like '%feedback%'
        and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'reports_target_kind_check') not like '%coach%' then 'OK' else 'STOP' end
union all
select 'P3 the one-open-report index exists (0116 relies on it)',
  coalesce((select indexname from pg_indexes where tablename = 'reports' and indexname = 'reports_one_open'), 'missing'),
  case when exists (select 1 from pg_indexes where tablename = 'reports' and indexname = 'reports_one_open') then 'OK' else 'STOP' end
union all
select 'P4 no client role can read reports', 'authenticated ' || has_table_privilege('authenticated', 'public.reports', 'select')::text,
  case when not has_table_privilege('authenticated', 'public.reports', 'select') and not has_table_privilege('anon', 'public.reports', 'select') then 'OK' else 'STOP' end;
