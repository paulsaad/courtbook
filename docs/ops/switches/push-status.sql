-- Phone notifications on PRODUCTION: ready to be switched on? READ ONLY. No secret is shown, only whether it fits.
select * from (values
 (1, 'switch', (select value from app_settings where key = 'push_delivery'), 'off before, on after'),
 (2, 'database at 0178', (select (count(*) = 1)::text from release_meta.applied where name like '0178\_%'), 'true'),
 (3, 'one-minute schedule', (select count(*)::text from cron.job where jobname = 'matchslot-push-send' and active), '1'),
 (4, 'secret is 32 characters or more', coalesce((select (length(decrypted_secret) >= 32)::text from vault.decrypted_secrets where name = 'push_cron_secret'), 'missing'), 'true'),
 (5, 'address is the live website''s', coalesce((select (decrypted_secret = 'https://matchslot.app/api/internal/push/send')::text from vault.decrypted_secrets where name = 'push_send_url'), 'missing'), 'true'),
 (6, 'alerts that would go out at once when switched on', (select count(*)::text from push_outbox where status = 'pending' and created_at > now() - interval '24 hours'), '0'),
 (7, 'phones registered', (select count(*)::text from push_devices), 'information'),
 (8, 'unsent after 2 minutes / failed in 24 h', (select unsent_2min || ' / ' || failed_24h from push_health()), '0 / 0')
) v(row, item, now_, good) order by 1;
