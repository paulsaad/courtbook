#!/usr/bin/env bash
# 0124 staging package rehearsal (LOCAL ONLY, scratch databases, dropped after):
#   1. the preflight passes on 0001–0123 and fails once 0124 is there; 0124 applies; the postcheck passes
#   2. supabase/rollback/0124_down.sql gives a schema identical to 0001–0123 (fingerprint); 0124 applies again
#   3. with a device registered in the last day (push in use) the undo refuses and changes nothing
#   PSQL="sudo -u postgres psql" bash supabase/tests/push/push_undo.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
A=courtbook_p124a; B=courtbook_p124b; FAILS=0; MIG=supabase/migrations/0124_push_infrastructure.sql; DOWN=supabase/rollback/0124_down.sql
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
trap '$PSQL -q -d postgres -c "drop database if exists $A" -c "drop database if exists $B" >/dev/null 2>&1' EXIT
$PSQL -q -d postgres -c "drop database if exists $A" -c "drop database if exists $B" -c "create database $A" >/dev/null 2>&1
$PSQL -q -d $A -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
$PSQL -q -d $A -c "do \$\$ begin create role authenticator noinherit; exception when duplicate_object then null; end \$\$" >/dev/null 2>&1
for f in $(ls supabase/migrations/*.sql | sort); do
  [ "$(basename "$f" | cut -c1-4)" \< 0124 ] || continue
  $PSQL -q -d $A -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 2; }
done
$PSQL -q -d $A -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
$PSQL -q -d postgres -c "create database $B template $A" >/dev/null
fp() { $PSQL -At -d $1 -f supabase/tests/schema_fingerprint.sql; }
roles() { $PSQL -At -d $1 -c "select string_agg(rolname, ',' order by rolname) from pg_roles where rolname like 'push%'"; }
bad() { $PSQL -X -At -F '|' -d $1 -c "set default_transaction_read_only = on" -f supabase/live/push_0124_$2.sql 2>&1 | awk -F'|' '$NF != "OK" && $0 != "SET" { print }'; }
b=$(bad $B preflight); [ -z "$b" ]; ok "the preflight passes on 0001–0123${b:+ — $b}" $?
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $MIG >/dev/null 2>&1; ok "0124 applies on 0001–0123" $?
b=$(bad $B postcheck); [ -z "$b" ]; ok "the postcheck passes${b:+ — $b}" $?
bad $B preflight | grep -q "P1 nothing of 0124 is here yet"; ok "the preflight fails once 0124 is there" $?
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1; ok "the undo applies (nothing registered)" $?
diff <(fp $A) <(fp $B) >/dev/null && [ "$($PSQL -At -d $B -c "select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('push_sender', p.oid, 'execute') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')")" = 0 ]; ok "after the undo the schema is identical to 0001–0123; push_sender (a cluster role, kept) has no right here" $?
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $MIG >/dev/null 2>&1; ok "0124 applies again after the undo" $?
b=$(bad $B postcheck); [ -z "$b" ]; ok "the postcheck passes after the re-apply${b:+ — $b}" $?
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $MIG >/dev/null 2>&1; ok "0124 applied twice in a row (idempotent)" $?
P=$($PSQL -At -d $B -c "insert into auth.users (id, phone) values (gen_random_uuid(), '+96170000124') returning id" | head -1)
$PSQL -q -d $B -c "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform) values (gen_random_uuid(), '$P', sha256('x'::bytea), gen_random_uuid(), 'ExponentPushToken[undo-test-device-01]', 'ios')" >/dev/null
before=$(fp $B | md5sum)
out=$($PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $DOWN 2>&1)
echo "$out" | grep -q "refused: 1 device(s) registered in the last day"; ok "with a device registered in the last day the undo refuses" $?
[ "$(fp $B | md5sum)" = "$before" ]; ok "...and nothing changed" $?
echo "RESULT: $([ $FAILS = 0 ] && echo PASS || echo FAIL)"
[ $FAILS = 0 ]
