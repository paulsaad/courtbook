-- 0134 postcheck, read only (9 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'close_club takes the courts through lock_courts before the insert', '',
  case when position('lock_courts' in pg_get_functiondef('close_club(uuid, timestamptz, timestamptz, text)'::regprocedure))
          < position('insert into blocks' in pg_get_functiondef('close_club(uuid, timestamptz, timestamptz, text)'::regprocedure))
        and position('lock_courts' in pg_get_functiondef('close_club(uuid, timestamptz, timestamptz, text)'::regprocedure)) > 0 then 'OK' else 'STOP' end
union all select 'still security definer with search_path public', '', case when (select prosecdef and proconfig = '{search_path=public}' from pg_proc where oid = 'close_club(uuid, timestamptz, timestamptz, text)'::regprocedure) then 'OK' else 'STOP' end
union all select 'still callable by staff (authenticated) and not by visitors', '',
  case when has_function_privilege('authenticated', 'close_club(uuid, timestamptz, timestamptz, text)', 'execute')
        and not has_function_privilege('anon', 'close_club(uuid, timestamptz, timestamptz, text)', 'execute') then 'OK' else 'STOP' end;
