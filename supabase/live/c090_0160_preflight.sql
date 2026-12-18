-- 0160 s12 coaching preflight: read only (Main, 18 Dec; DRAFT stage, prepared, never run). Every row must be OK.

select '0159_coaching_platform.sql recorded', ((select count(*) from staging_meta.applied where name = '0159_coaching_platform.sql'))::text, case when coalesce((exists (select 1 from staging_meta.applied where name = '0159_coaching_platform.sql')), false) then 'OK' else 'STOP' end
union all select '0160 not recorded yet', (coalesce((select string_agg(name, ', ') from staging_meta.applied where name > '0159_coaching_platform.sql'), 'none'))::text, case when coalesce((not exists (select 1 from staging_meta.applied where name > '0159_coaching_platform.sql')), false) then 'OK' else 'STOP' end;
