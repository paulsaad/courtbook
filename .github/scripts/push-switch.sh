#!/usr/bin/env bash
# The database's push switch (0135's app_settings 'push_delivery'; owner only, its trigger refuses every client role).
#   push-switch.sh <db url> on|off|status
# off  = the emergency stop: the very next claim hands out nothing, the schedule's tick returns 'off' (0157) and the
#        sender route sends nothing; queued work waits (it expires after 24 h). Always allowed.
# on   = only with the workflow's own phrase (checked by the caller) and only when stage s11 is complete (0158 recorded),
#        the sender's schedule exists, and the website's route is configured (the two Vault secrets exist). Never
#        prints a secret: only whether each exists.
# status = read only.
set -euo pipefail
db=$1; want=$2
q() { psql "$db" -X -v ON_ERROR_STOP=1 -At -c "$1"; }
show() {
  echo "push_delivery: $(q "select coalesce((select value from app_settings where key = 'push_delivery'), 'missing')")"
  echo "stage s11 complete (0158 recorded): $(q "select exists (select 1 from staging_meta.applied where name = '0158_s11_internal_helper_grants.sql')")"
  echo "schedule matchslot-push-send active: $(q "select case when to_regclass('cron.job') is null then 'no pg_cron' else (xpath('/row/c/text()', query_to_xml('select count(*) c from cron.job where jobname = ''matchslot-push-send'' and active', false, true, '')))[1]::text end")"
  echo "Vault secrets present (names only): $(q "select case when to_regclass('vault.secrets') is null then 'no vault' else (xpath('/row/c/text()', query_to_xml('select string_agg(name, '','' order by name) c from vault.secrets where name in (''push_send_url'', ''push_cron_secret'')', false, true, '')))[1]::text end")"
}
case $want in
  status) show ;;
  off) q "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null; show
       [ "$(q "select value from app_settings where key = 'push_delivery'")" = off ] || { echo "::error::push_delivery is not off"; exit 1; } ;;
  on)  [ "$(q "select exists (select 1 from staging_meta.applied where name = '0158_s11_internal_helper_grants.sql')")" = t ] || { echo "::error::stage s11 is not complete (0158 not recorded): push stays off."; exit 1; }
       out=$(show); echo "$out"
       echo "$out" | grep -q '^schedule matchslot-push-send active: 1$' || { echo "::error::the sender's schedule is missing: push stays off."; exit 1; }
       echo "$out" | grep -q '^Vault secrets present (names only): push_cron_secret,push_send_url$' || { echo "::error::the Vault secrets push_send_url and push_cron_secret are not both stored: push stays off."; exit 1; }
       q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
       echo "push_delivery now: $(q "select value from app_settings where key = 'push_delivery'")" ;;
  *) echo "usage: push-switch.sh <db> on|off|status"; exit 2 ;;
esac
