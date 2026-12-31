#!/usr/bin/env bash
# docs/ops/switches: the four paste-in switches and the status table do what they say, and "on" refuses when anything is missing.
# On a copy of a rolled-out database. LOCAL ONLY:  sudo -u postgres bash supabase/tests/promotion/switches.sh
set -u; cd "$(dirname "$0")/../../.."; SRC=${SRC:-prod_rollout_77}; T=switches_q; D=docs/ops/switches; bad=0
psql -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
q() { psql -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=terse -d $T "$@" 2>&1; }; want() { if grep -qF -- "$3" <<<"$2"; then echo "ok   $1"; else echo "FAIL $1: $2"; bad=1; fi; }
q -c "create schema if not exists cron; create table if not exists cron.job (jobname text, active boolean); create schema if not exists vault; create table if not exists vault.decrypted_secrets (name text, decrypted_secret text)" >/dev/null
want "push on: refused without the schedule" "$(q -f $D/push-on.sql)" "the schedule is missing"
q -c "insert into cron.job values ('matchslot-push-send', true)"; want "push on: refused without the two Vault values" "$(q -f $D/push-on.sql)" "missing or wrong"
q -c "insert into vault.decrypted_secrets values ('push_cron_secret', repeat('x', 64)), ('push_send_url', 'https://staging.matchslot.app/api/internal/push/send')"; want "push on: refused with another website's address" "$(q -f $D/push-on.sql)" "missing or wrong"
q -c "update vault.decrypted_secrets set decrypted_secret = 'https://matchslot.app/api/internal/push/send' where name = 'push_send_url'"
q -c "alter table push_outbox disable trigger all; insert into push_outbox (installation, profile_id, kind, g) select gen_random_uuid(), id, 'r', 1 from profiles limit 1" >/dev/null
if [ "$(q -c "select count(*) from push_outbox where status = 'pending'")" != 0 ]; then want "push on: refused while old alerts wait" "$(q -f $D/push-on.sql)" "alerts are waiting"; q -c "delete from push_outbox"; else echo "FAIL no waiting alert could be planted"; bad=1; fi
s=$(q -f $D/push-status.sql); want "status: everything ready" "$(grep -c '|true|true\|matchslot\|^3|one-minute schedule|1|1' <<<"$s")" "4"; if grep -qE "x{32}" <<<"$s"; then echo "FAIL the status shows the secret"; bad=1; else echo "ok   the status shows no secret"; fi
want "push on" "$(q -f $D/push-on.sql)" "push_delivery|on"; want "push STOP" "$(q -f $D/push-STOP.sql)" "push_delivery|off"
want "photos on" "$(q -f $D/photos-on.sql)" "photo_uploads_paused|off"; want "photos STOP" "$(q -f $D/photos-STOP.sql)" "photo_uploads_paused|on"
q -c "create schema staging_meta; create table staging_meta.applied (name text)"; want "push on: refused on staging" "$(q -f $D/push-on.sql)" "this is staging"; want "photos on: refused on staging" "$(q -f $D/photos-on.sql)" "this is staging"
psql -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1; [ $bad = 0 ] && echo "SWITCHES: PASS" || { echo "SWITCHES: FAIL"; exit 1; }
