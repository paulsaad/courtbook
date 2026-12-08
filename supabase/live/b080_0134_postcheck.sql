-- 0134 postcheck, read only (9 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'close_club takes the courts through lock_courts before the insert', '',
  case when position('lock_courts' in pg_get_functiondef('close_club(uuid, timestamptz, timestamptz, text)'::regprocedure))
          < position('insert into blocks' in pg_get_functiondef('close_club(uuid, timestamptz, timestamptz, text)'::regprocedure))
        and position('lock_courts' in pg_get_functiondef('close_club(uuid, timestamptz, timestamptz, text)'::regprocedure)) > 0 then 'OK' else 'STOP' end
union all select 'still security definer with search_path public', '', case when (select prosecdef and proconfig = '{search_path=public}' from pg_proc where oid = 'close_club(uuid, timestamptz, timestamptz, text)'::regprocedure) then 'OK' else 'STOP' end
union all select 'still callable by staff (authenticated) and not by visitors', '',
  case when has_function_privilege('authenticated', 'close_club(uuid, timestamptz, timestamptz, text)', 'execute')
        and not has_function_privilege('anon', 'close_club(uuid, timestamptz, timestamptz, text)', 'execute') then 'OK' else 'STOP' end
union all select 'expire_stale_holds takes the court before the holds', '',
  case when position('from courts where id = p_court for update' in pg_get_functiondef('expire_stale_holds(uuid)'::regprocedure))
          between 1 and position('from bookings where court_id = p_court' in pg_get_functiondef('expire_stale_holds(uuid)'::regprocedure)) then 'OK' else 'STOP' end
union all select 'expire_stale_holds callable only by the database itself', '',
  case when not has_function_privilege('authenticated', 'expire_stale_holds(uuid)', 'execute') and not has_function_privilege('anon', 'expire_stale_holds(uuid)', 'execute')
        and not has_function_privilege('service_role', 'expire_stale_holds(uuid)', 'execute') then 'OK' else 'STOP' end;
