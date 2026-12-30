-- Production, before 0078 (production_exact_0077.sql). Read only. Rows: item|detail|OK or STOP.
select 'no function has Windows line ends', count(*)::text || ' with', case when count(*) = 0 then 'OK' else 'STOP' end from pg_proc p
 where p.pronamespace = 'public'::regnamespace and position(E'\r' in p.prosrc) > 0
union all select 'the two trigger functions have the rights of the files (until 0078; later files decide)', '', case
  when exists (select 1 from staging_meta.applied where name like '0078\_%') or (has_function_privilege('authenticated', 'price_rules_no_overlap()', 'execute') and has_function_privilege('authenticated', 'sync_match_with_booking()', 'execute')) then 'OK' else 'STOP' end;
