-- 0128 walk-in request ids preflight, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select '0127 applied first', coalesce((select name from staging_meta.applied where name like '0127_%'), 'not applied'), case when exists (select 1 from staging_meta.applied where name like '0127_%') then 'OK' else 'STOP' end
union all select 'staff_book_req not there yet', '', case when to_regprocedure('staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid)') is null then 'OK' else 'STOP' end
union all select 'staff_book_requests not there yet', '', case when to_regclass('public.staff_book_requests') is null then 'OK' else 'STOP' end;
