-- 0160 s12 coaching preflight: read only (Main, 18 Dec; stage s12 (18 Dec correction: built-in sha256, no pgcrypto), prepared, never run). Every row must be OK.

select '0159_coaching_platform.sql recorded', ((select count(*) from staging_meta.applied where name = '0159_coaching_platform.sql'))::text, case when coalesce((exists (select 1 from staging_meta.applied where name = '0159_coaching_platform.sql')), false) then 'OK' else 'STOP' end
union all select 'nothing later than 0159', (coalesce((select string_agg(name, ', ') from staging_meta.applied where name > '0159_coaching_platform.sql'), 'none'))::text, case when coalesce((not exists (select 1 from staging_meta.applied where name > '0159_coaching_platform.sql')), false) then 'OK' else 'STOP' end
union all select 'push delivery is off', ((select value from app_settings where key = 'push_delivery'))::text, case when coalesce(((select value from app_settings where key = 'push_delivery') = 'off'), false) then 'OK' else 'STOP' end;
