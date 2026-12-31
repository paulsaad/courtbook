#!/usr/bin/env bash
# 0.8.0 staging: READ-ONLY release preflight, before step 1 of docs/release/AUTHORIZATION-REGISTER-8DEC.md §3 (Main,
# 8 Dec). Changes nothing anywhere: every database session sets itself read only (SET default_transaction_read_only
# = on, as the first command of the session; PGOPTIONS is NOT used: Supabase's pooler, Supavisor, ignores the
# 'options' startup parameter, so it would leave the session writable) and GitHub is only read. Every row is reported; any FAIL makes the run fail. The workflow calls it (action rel080_preflight).
#   R1 the exact staging project (database, API address, service key; database = API)
#   R2a the staging marker exists
#   R2b the session is read only: transaction_read_only = on AND a write is actually refused (a probe CREATE TEMP TABLE
#       must fail with "read-only transaction"; a temporary table is session-local, so even a failure of this check
#       could not change staging)
#   R3 staging is at 0122: every migration of this branch up to 0122 applied, none of 0123 and later
#   R4 what will be applied is exactly the reviewed set, byte for byte (sha256 = the register's fingerprints)
#   R5 the first step's own preflight (0123) passes now
#   R6 nothing in flight: no transaction open over 5 minutes, no lock waited on
#   R7 Paul's staging sign-in exists (for the basic check of candidate 8 before S1)
#   R8 a verified, KEPT staging backup at most 12 h old, with the sha256 Paul typed, taken after the last migration
# Env: DB, STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY; BACKUP_OK, BACKUP_LINE, BACKUP_CREATED (from the placement job).
# Local rehearsal only: FX_REHEARSAL/FX_API_BASE (see accounts.mjs), BACKUP_PROOF_ARGS (staging-backup-proof.py test files).
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
RO="set default_transaction_read_only = on"
export FX_READ_ONLY_SQL="$RO"   # accounts.mjs identity (R1) opens its sessions the same way
# rehearsal only (a local database): leave R2-R8's sessions writable, to prove R2b notices
if [ "${FX_REHEARSAL:-}" = 1 ] && [[ "$DB" =~ @(127\.0\.0\.1|localhost)[:/] ]] && [ "${FX_TEST_NO_RO_SET:-}" = 1 ]; then RO="select 1 where false"; fi
fails=0; total=0
row() { printf '%-5s %s\n' "$1" "$2"; total=$((total + 1)); [ "$1" = ok ] || fails=$((fails + 1)); }
# one read-only session per query; a psql error is kept (first line) for the row that needed it, never hidden
sq() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "$RO" -c "$1" 2>/tmp/rel080-sq.err; }
sqerr() { grep -m1 -E 'ERROR|FATAL|error' /tmp/rel080-sq.err | sed 's/^psql:[^ ]* //' | cut -c1-200; }

# the register's fingerprints (sha256, first 16), the files this release applies, in order
EXPECT="0123_booking_confirmations c2eee0851880eb31
0124_push_infrastructure a7256a44b05ee5a1
0125_m1_expand 364c0798c5d3cd9b
0126_m1_restrict fa973f52861563b1
0127_booking_cutoff_snapshot 687ba31a536f6fd5
0128_staff_book_requests bcfd384ef24c8253
0129_availability_api 58b21fe57054eae9
0130_price_acceptance d9eda83114a499e2
0132_payment_state 542da5b63ee645df
0133_legacy_booking_expand 9936889a3da9f4b1
0134_lock_order_fixes 053a6a591cf2b36d
0135_push_token_possession 6dde2a6eceffd4bf"
STAGED_0136=9dcb217f91830e37

# R1
if out=$(node .github/scripts/device-fixtures/accounts.mjs identity 2>&1); then row ok "R1 $out"; else row FAIL "R1 $(echo "$out" | tail -1)"; echo "stopping: not proven to be staging"; exit 1; fi
# R2a
m=$(sq "select to_regclass('staging_meta.applied') is not null")
if [ "$m" = t ]; then row ok "R2a staging marker staging_meta.applied present"
else row FAIL "R2a staging marker: $([ "$m" = f ] && echo "staging_meta.applied does not exist" || echo "query failed: $(sqerr)")"; echo "stopping"; exit 1; fi
# R2b: the setting, then a write that must be refused, in the same session
ro=$(psql "$DB" -X -q -At -c "$RO" -c "select current_setting('transaction_read_only')" -c "create temp table rel080_read_only_probe (x int)" 2>/tmp/rel080-ro.err)
if [ "$ro" = on ] && grep -q "cannot execute CREATE TABLE in a read-only transaction" /tmp/rel080-ro.err; then
  row ok "R2b this session is read only (transaction_read_only = on; a write was refused)"
else row FAIL "R2b the session is not read only (transaction_read_only = ${ro:-unknown}; write refused: $(grep -q 'read-only transaction' /tmp/rel080-ro.err && echo yes || echo no))"; echo "stopping"; exit 1; fi
# R3
sq "select name from staging_meta.applied" | sed 's/\.sql$//' | sort > /tmp/rel080-applied.txt
last=$(sed -n 's/^\([0-9]\{4\}\)_.*/\1/p' /tmp/rel080-applied.txt | sort | tail -1)
missing=""; for f in supabase/migrations/*.sql; do n=$(basename "$f" .sql); [ "$((10#${n:0:4}))" -gt 122 ] && continue; grep -qx "$n" /tmp/rel080-applied.txt || missing="$missing ${n:0:4}"; done
later=$(awk '$0 >= "0123"' /tmp/rel080-applied.txt | cut -c1-4 | paste -sd' ')
if [ "$last" = 0122 ] && [ -z "$missing" ] && [ -z "$later" ]; then row ok "R3 staging is at 0122: every earlier migration of this branch applied, nothing from 0123 on"
else row FAIL "R3 staging is not at 0122 (highest applied ${last:-none}; not applied:${missing:- none}; already applied from 0123 on: ${later:-none})"; fi
# R4
got=$(for f in supabase/migrations/*.sql; do n=$(basename "$f" .sql); [ "$((10#${n:0:4}))" -gt 122 ] && echo "$n $(sha256sum "$f" | cut -c1-16)"; done)
s136=$(sha256sum supabase/staged/0136_legacy_booking_restrict.sql 2>/dev/null | cut -c1-16)
if [ "$got" = "$EXPECT" ] && [ "$s136" = "$STAGED_0136" ] && ! compgen -G "supabase/migrations/013[16]_*" >/dev/null; then
  row ok "R4 the 12 migrations to apply (0123-0135, no 0131) and staged 0136 match the register byte for byte"
else row FAIL "R4 the migrations on this branch differ from the register: $(diff <(echo "$EXPECT") <(echo "$got") | grep '^[<>]' | paste -sd';')${s136:+; staged 0136 $s136}"; fi
# R5
if out=$(bash .github/scripts/run-check.sh "$DB" supabase/live/confirmations_0123_preflight.sql status 2>&1); then row ok "R5 0123's own preflight passes now ($(echo "$out" | grep -c '^ok') rows ok)"
else row FAIL "R5 0123's own preflight: $(echo "$out" | grep -E '^(STOP|FAIL|::error)' | head -3 | paste -sd';')"; fi
# R6
long=$(sq "select count(*) from pg_stat_activity where xact_start < now() - interval '5 minutes' and pid <> pg_backend_pid() and datname = current_database()")
wait=$(sq "select count(*) from pg_locks where not granted")
if [ "$long" = 0 ] && [ "$wait" = 0 ]; then row ok "R6 nothing in flight (no transaction open over 5 minutes, no lock waited on; $(sq "select count(*) from pg_stat_activity where datname = current_database()") sessions)"
else row FAIL "R6 in flight: $long transaction(s) open over 5 minutes, $wait lock(s) waited on"; fi
# R7
if [ "$(sq "select count(*) from auth.users where lower(email) = 'paul.tester@courtbook.test' and email_confirmed_at is not null")" = 1 ]; then row ok "R7 Paul's staging sign-in paul.tester@courtbook.test exists (for the basic check of candidate 7)"
else row FAIL "R7 Paul's staging sign-in is missing: run the 'tester' action first"; fi
# R8 — in the workflow the backup proof runs in the job without database secrets (placement, actions: read) and
# arrives here as BACKUP_OK / BACKUP_LINE / BACKUP_CREATED; the local rehearsal runs it here with test files.
if [ -n "${BACKUP_PROOF_ARGS:-}" ]; then
  # shellcheck disable=SC2086
  if out=$(python3 .github/scripts/staging-backup-proof.py $BACKUP_PROOF_ARGS 2>&1); then BACKUP_OK=true; else BACKUP_OK=false; fi
  BACKUP_LINE=$(echo "$out" | grep -v '^BACKUP_CREATED=' | sed 's/::error:://' | head -1); BACKUP_CREATED=$(echo "$out" | sed -n 's/^BACKUP_CREATED=//p')
fi
if [ "${BACKUP_OK:-}" != true ]; then row FAIL "R8 ${BACKUP_LINE:-no staging backup named (evidence = '<backup run id> <sha256>'): step 0 first}"
elif [[ ! "${BACKUP_CREATED:-}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T ]]; then row FAIL "R8 the backup's start time is unknown"
else
  after=$(sq "select count(*) from staging_meta.applied where applied_at >= '$BACKUP_CREATED'::timestamptz")
  if [ "$after" = 0 ]; then row ok "R8 $BACKUP_LINE; no migration applied since"
  else row FAIL "R8 the backup is older than ${after:-?} migration(s) applied since: take a new one"; fi
fi
echo
echo "for information: $(sq "select format('%s accounts, %s clubs, %s bookings (%s upcoming), %s games', (select count(*) from auth.users), (select count(*) from clubs), (select count(*) from bookings), (select count(*) from bookings where status = 'confirmed' and start_at > now()), (select count(*) from matches))")"
if [ "$fails" = 0 ]; then echo "0.8.0 STAGING PREFLIGHT: READY ($total of $total). Nothing was changed."; else echo "::error::0.8.0 STAGING PREFLIGHT: NOT READY ($fails of $total failed). Nothing was changed."; exit 1; fi
