-- 0129 postcheck, read only (8 Dec; prepared for staging-db.yml, never run). Rows: item|detail|OK or STOP.
select 'club_day_order and club_day_summary_for present', '', case when to_regprocedure('club_day_order(date, sport, text, text, text)') is not null and to_regprocedure('club_day_summary_for(date, sport, text, text, text, uuid[])') is not null then 'OK' else 'STOP' end
union all select 'visitors may list clubs (public browse)', '', case when has_function_privilege('anon', 'club_day_order(date, sport, text, text, text)', 'execute') then 'OK' else 'STOP' end
union all select 'visitors may read prices', '', case when has_function_privilege('anon', 'quote_prices(jsonb)', 'execute') then 'OK' else 'STOP' end
;
