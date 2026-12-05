-- 0116 (coach reports): READ-ONLY postcheck. Every row must end in OK.
select 'Q1 reports accept coach', coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'reports_target_kind_check'), 'missing'),
  case when (select pg_get_constraintdef(oid) from pg_constraint where conname = 'reports_target_kind_check') like '%coach%' then 'OK' else 'STOP' end
union all
select 'Q2 both notice triggers are attached and enabled',
  coalesce((select string_agg(tgname || ':' || tgenabled::text, ',' order by tgname) from pg_trigger where tgrelid = 'public.reports'::regclass and tgname in ('reports_coach_notice', 'reports_coach_escalated')), 'missing'),
  case when (select count(*) from pg_trigger where tgrelid = 'public.reports'::regclass and tgname in ('reports_coach_notice', 'reports_coach_escalated') and tgenabled = 'O') = 2 then 'OK' else 'STOP' end
union all
select 'Q3 report_content: players may call it, signed-out visitors may not; the triggers are not callable',
  'auth ' || has_function_privilege('authenticated', 'public.report_content(text,uuid,text,text)', 'execute')::text
    || ', anon ' || has_function_privilege('anon', 'public.report_content(text,uuid,text,text)', 'execute')::text,
  case when has_function_privilege('authenticated', 'public.report_content(text,uuid,text,text)', 'execute')
        and not has_function_privilege('anon', 'public.report_content(text,uuid,text,text)', 'execute')
        and not has_function_privilege('authenticated', 'public.coach_report_notice()', 'execute')
        and not has_function_privilege('authenticated', 'public.coach_report_escalated()', 'execute') then 'OK' else 'STOP' end
union all
select 'Q4 report_content enforces the directory rule and the escalation (0116 text present)',
  coalesce((select md5(prosrc) from pg_proc where proname = 'report_content'), 'missing'),
  case when (select prosrc from pg_proc where proname = 'report_content') like '%cc.status = ''approved''%'
        and (select prosrc from pg_proc where proname = 'report_content') like '%excluded.reason = ''danger''%' then 'OK' else 'STOP' end;
