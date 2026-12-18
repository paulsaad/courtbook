-- 0161 s12 coaching preflight: read only (Main, 18 Dec; stage s12 (18 Dec correction: built-in sha256, no pgcrypto), prepared, never run). Every row must be OK.

select '0160_coaching_chat_lifecycle.sql recorded', ((select count(*) from staging_meta.applied where name = '0160_coaching_chat_lifecycle.sql'))::text, case when coalesce((exists (select 1 from staging_meta.applied where name = '0160_coaching_chat_lifecycle.sql')), false) then 'OK' else 'STOP' end
union all select '0161 not recorded yet', (coalesce((select string_agg(name, ', ') from staging_meta.applied where name > '0160_coaching_chat_lifecycle.sql'), 'none'))::text, case when coalesce((not exists (select 1 from staging_meta.applied where name > '0160_coaching_chat_lifecycle.sql')), false) then 'OK' else 'STOP' end;
