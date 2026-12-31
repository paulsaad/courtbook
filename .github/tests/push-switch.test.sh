#!/usr/bin/env bash
# push-switch.sh (19 Dec): 'on' refuses while the tick would skip every run in silence; status shows booleans, the host
# and push_health, never a secret value. LOCAL: a copy of club090 (s9) with s10-s12 applied, a stand-in vault schema
# and cron.job table, a staging_meta marker.
#   PSQL="sudo -u postgres psql" DBURL=<local url to the copy, e.g. postgresql:///pushsw_q?host=/var/run/postgresql> bash .github/tests/push-switch.test.sh
set -u
cd "$(dirname "$0")/../.." || exit 2
PSQL=${PSQL:-psql}; T=pushsw_q; SRC=${SRC:-club090}; FAILS=0; n=0
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[01]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/psw.err || { echo "$f did not apply"; head -3 /tmp/psw.err; exit 2; }
done
db "create schema staging_meta; create table staging_meta.applied (name text primary key); insert into staging_meta.applied values ('0158_s11_internal_helper_grants.sql');
    create schema if not exists cron; create table if not exists cron.job (jobname text, active boolean); insert into cron.job values ('matchslot-push-send', true);
    create schema vault; create table vault.secrets (name text primary key, secret text); create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
    insert into app_settings (key, value) values ('push_delivery', 'off') on conflict (key) do update set value = 'off'" >/dev/null
U=${DBURL:-postgresql:///$T?host=/var/run/postgresql}
sw() { if [ -n "${DBURL:-}" ]; then bash .github/scripts/push-switch.sh "$U" "$1"; else sudo -u postgres bash .github/scripts/push-switch.sh "$U" "$1"; fi > /tmp/psw.out 2>&1; }
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); sed 's/^/        | /' /tmp/psw.out | tail -8; fi; }
state() { db "select value from app_settings where key = 'push_delivery'"; }
SECRET_SHORT=abcdefghijklmnopqrstuvwxyz01234; SECRET_OK=abcdefghijklmnopqrstuvwxyz0123456789
db "insert into vault.secrets values ('push_cron_secret', '$SECRET_SHORT'), ('push_send_url', 'https://staging.matchslot.app/api/internal/push/send')" >/dev/null
sw on; ok "S1 a 31-character secret: refused, push stays off" $([ $? -ne 0 ] && grep -q "skip every run in silence" /tmp/psw.out && [ "$(state)" = off ] && echo 0 || echo 1)
ok "S2 no secret value printed" $(! grep -q "$SECRET_SHORT" /tmp/psw.out && grep -q "secret_32_or_more=false" /tmp/psw.out && echo 0 || echo 1)
db "update vault.secrets set secret = '$SECRET_OK' where name = 'push_cron_secret'; update vault.secrets set secret = 'https://staging.matchslot.app/api/internal/push/send/' where name = 'push_send_url'" >/dev/null
sw on; ok "S3 an address with a trailing slash: refused" $([ $? -ne 0 ] && grep -q "address_shape_ok=false" /tmp/psw.out && [ "$(state)" = off ] && echo 0 || echo 1)
db "update vault.secrets set secret = 'https://matchslot.app/api/internal/push/send' where name = 'push_send_url'" >/dev/null
sw on; ok "S4 the production host in staging's Vault: refused" $([ $? -ne 0 ] && grep -q "host=matchslot.app$" /tmp/psw.out && [ "$(state)" = off ] && echo 0 || echo 1)
db "update vault.secrets set secret = 'https://staging.matchslot.app/api/internal/push/send' where name = 'push_send_url'" >/dev/null
sw status; ok "S5 status: booleans, host and push_health, read only" $(grep -q "secret_32_or_more=true address_shape_ok=true host=staging.matchslot.app" /tmp/psw.out && grep -q "^push_health: unsent_2min=" /tmp/psw.out && ! grep -q "$SECRET_OK" /tmp/psw.out && [ "$(state)" = off ] && echo 0 || echo 1)
sw on; ok "S6 usable values: on" $(grep -q "push_delivery now: on" /tmp/psw.out && [ "$(state)" = on ] && ! grep -q "$SECRET_OK" /tmp/psw.out && echo 0 || echo 1)
db "update vault.secrets set secret = 'x' where name = 'push_cron_secret'" >/dev/null
sw off; ok "S7 off is always allowed, even with unusable values" $([ "$(state)" = off ] && echo 0 || echo 1)
echo "push-switch: $((n - FAILS)) of $n passed"; [ $FAILS = 0 ]
