-- Phone notifications ON, PRODUCTION only. Its own GO, after push-status.sql is good. Refuses when something is missing.
do $$ begin
  if to_regclass('staging_meta.applied') is not null then raise exception 'this is staging: nothing done'; end if;
  if not exists (select 1 from release_meta.applied where name like '0178\_%') then raise exception 'production is not at 0178: nothing done'; end if;
  if (select count(*) from cron.job where jobname = 'matchslot-push-send' and active) <> 1 then raise exception 'the schedule is missing: nothing done'; end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'push_cron_secret' and length(decrypted_secret) >= 32)
     or not exists (select 1 from vault.decrypted_secrets where name = 'push_send_url' and decrypted_secret = 'https://matchslot.app/api/internal/push/send') then
    raise exception 'the two Vault values are missing or wrong: nothing done'; end if;
  if exists (select 1 from push_outbox where status = 'pending' and created_at > now() - interval '24 hours') then raise exception 'alerts are waiting and would all go out now: nothing done, tell Main'; end if;
  update app_settings set value = 'on' where key = 'push_delivery';
end $$;
select key, value from app_settings where key = 'push_delivery';
