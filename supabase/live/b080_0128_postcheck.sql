-- 0128 postcheck, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'staff_book_requests present, row level security on, no client grant', '', case when to_regclass('public.staff_book_requests') is not null and (select relrowsecurity from pg_class where oid = 'staff_book_requests'::regclass) and not has_table_privilege('authenticated', 'staff_book_requests', 'select') then 'OK' else 'STOP' end
union all select 'staff_book_req callable by signed-in staff (checked inside)', '', case when has_function_privilege('authenticated', 'staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid)', 'execute') then 'OK' else 'STOP' end
union all select 'staff_book_req not anonymous', '', case when not has_function_privilege('anon', 'staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid)', 'execute') then 'OK' else 'STOP' end
union all select 'desk_request_outcome', '', case when to_regprocedure('desk_request_outcome(uuid, uuid)') is not null then 'OK' else 'STOP' end
union all select 'desk_withdraw_request', '', case when to_regprocedure('desk_withdraw_request(uuid, uuid)') is not null then 'OK' else 'STOP' end
;
