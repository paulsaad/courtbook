#!/usr/bin/env bash
# M12 staging package rehearsal for EVERY payment migration (review of #199: preflight/postcheck for 0107–0110; 0114).
# LOCAL ONLY, scratch databases dropped after. From every migration below 0105 (+ the demo seed), one step at a time:
#   before N: N's preflight passes (part 1) and N's postcheck fails;  after N: the postcheck passes and the preflight's
#   "nothing of N is here yet" fails. Then 0114's rollback gives the schema of 0110 back (fingerprint) and refuses,
#   changing nothing, once a MatchSlot-fault refund is recorded.
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/m12_checks.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
S=courtbook_m12chk; R=courtbook_m12chk_ref; FAILS=0
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
trap '$PSQL -q -d postgres -c "drop database if exists $S" -c "drop database if exists $R" >/dev/null 2>&1' EXIT
$PSQL -q -d postgres -c "drop database if exists $S" -c "drop database if exists $R" -c "create database $S" >/dev/null
$PSQL -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  [ "$(basename "$f" | cut -c1-4)" \< 0105 ] || continue
  $PSQL -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 2; }
done
$PSQL -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
part1_bad() { $PSQL -X -At -F '|' -d $S -c "set default_transaction_read_only = on" -f "$1" 2>&1 | awk -F'|' '$1 == "1" && $3 != "t" { print $2 } $0 !~ /\|/ && $0 != "SET" { print }'; }
all_bad() { $PSQL -X -At -F '|' -d $S -c "set default_transaction_read_only = on" -f "$1" 2>&1 | awk -F'|' '$2 != "t" && $0 != "SET" { print }'; }
fp() { $PSQL -At -d $1 -f supabase/tests/schema_fingerprint.sql; }
for step in 0105:m12_1 0106:m12_2 0107:m12_3 0108:m12_4 0109:m12_5 0110:m12_6 0114:m12_7; do
  n=${step%%:*}; pre=supabase/live/${step#*:}_${n}_preflight.sql; post=supabase/live/${step#*:}_${n}_postcheck.sql
  [ "$n" = 0114 ] && $PSQL -q -d postgres -c "create database $R template $S" >/dev/null   # the schema 0114 must give back
  bad=$(part1_bad $pre); [ -z "$bad" ]; ok "$n: the preflight passes before it${bad:+ — $bad}" $?
  [ -n "$(all_bad $post)" ]; ok "$n: the postcheck fails before it (it checks something)" $?
  $PSQL -q -d $S -v ON_ERROR_STOP=1 -1 -f $(ls supabase/migrations/${n}_*.sql) >/dev/null 2>&1; ok "$n applies, one transaction" $?
  bad=$(all_bad $post); [ -z "$bad" ]; ok "$n: the postcheck passes after it${bad:+ — $bad}" $?
  part1_bad $pre | grep -q "nothing of $n is here yet"; ok "$n: the preflight refuses once it is there" $?
done
$PSQL -q -d $S -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0114_down.sql >/dev/null 2>&1; ok "0114: the rollback applies while no MatchSlot-fault record exists" $?
diff <(fp $R) <(fp $S) >/dev/null; ok "0114: after the rollback the schema is identical to before it" $?
$PSQL -q -d $S -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0114_m12_platform_fault_and_owed_back.sql >/dev/null 2>&1; ok "0114 applies again" $?
$PSQL -q -d $S -c "insert into platform_fault_cancellations (booking_id, admin_id, note, booking_was) values (gen_random_uuid(), gen_random_uuid(), 'rehearsal', 'cancelled')" >/dev/null
before=$(fp $S | md5sum)
out=$($PSQL -q -d $S -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0114_down.sql 2>&1)
echo "$out" | grep -q "refused: platform-fault cancellations exist" && [ "$(fp $S | md5sum)" = "$before" ]
ok "0114: with a MatchSlot-fault record the rollback refuses and changes nothing" $?
[ $FAILS = 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL ($FAILS)"; exit $FAILS
