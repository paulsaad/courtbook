#!/usr/bin/env bash
# supabase/live/m86_worker_check.sql: the worker check must fail whenever the database disagrees with what the caller
# expects (active or disabled), and pass otherwise. Runs the check exactly as the workflows do (read-only session,
# ON_ERROR_STOP) against scratch copies; asserts the exit code and the verdict line.
# LOCAL ONLY. Needs courtbook_test (built by run.sh).
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
#   PSQL="sudo -u postgres psql" bash supabase/tests/m86/worker_check.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_worker_check; E=courtbook_worker_check_empty
CHECK=supabase/live/m86_worker_check.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" \
  -c "drop database if exists $E" -c "create database $E" >/dev/null || { echo "could not make the scratch copies (run run.sh first)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_worker_check" -c "drop database if exists courtbook_worker_check_empty" >/dev/null 2>&1' EXIT

status=0; n=0
sql() { $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -c "$1" >/dev/null || { echo "setup failed: $1"; exit 2; }; }
heartbeat() {   # $1 = interval ago ('' = no row, 'null' = a row with no time)
  sql "delete from deletion_worker"
  case "$1" in '') ;; null) sql "insert into deletion_worker (id, last_run_at) values (true, null)";;
    *) sql "insert into deletion_worker (id, last_run_at) values (true, now() - interval '$1')";; esac
}
# expect <case> <db> <psql -v args...> -- <PASS|FAIL> <text the verdict must contain>
check() {
  local name=$1 db=$2; shift 2; local vars=(); while [ "$1" != "--" ]; do vars+=(-v "$1"); shift; done; shift
  local want=$1 text=$2 out code
  out=$($PSQL -d "$db" -X -v ON_ERROR_STOP=1 "${vars[@]}" -c "set default_transaction_read_only = on" -f $CHECK 2>&1); code=$?
  n=$((n + 1))
  local verdict; verdict=$(echo "$out" | grep -o "WORKER CHECK [A-Z]*.*" | head -1)
  if [ "$want" = PASS ] && [ $code -eq 0 ] && [[ "$verdict" == "WORKER CHECK PASS"*"$text"* ]]; then echo "ok   $name: exit 0, $verdict"
  elif [ "$want" = FAIL ] && [ $code -ne 0 ] && [[ "$verdict" == "WORKER CHECK FAIL"*"$text"* ]]; then echo "ok   $name: exit $code, $verdict"
  else echo "FAIL $name: wanted $want containing '$text', got exit $code"; echo "$out" | sed 's/^/     /'; status=1; fi
}

echo "== fresh heartbeat (the schedule runs)"
heartbeat '5 minutes'
check "W1 fresh, expected active"        $T expect=active   -- PASS "last run 5.0 min ago"
check "W2 fresh, expected disabled"      $T expect=disabled -- FAIL "something is still invoking it"
heartbeat '34 minutes'
check "W3 34 min, expected active (one run missed, inside the limit)" $T expect=active -- PASS "limit 35 min"

echo "== stale heartbeat (the schedule stopped)"
heartbeat '36 minutes'
check "W4 36 min, expected active"       $T expect=active   -- FAIL "more than 35 min; the schedule is not running"
heartbeat '146 minutes'
check "W5 146 min (the 5 Dec case: #304 was green), expected active" $T expect=active -- FAIL "last run 146.0 min ago"
check "W6 146 min, expected disabled"    $T expect=disabled -- PASS "gate closed"
heartbeat '50 minutes'
check "W7 50 min: gate still open (<1 h) but stale, expected active" $T expect=active -- FAIL "more than 35 min"
check "W8 50 min, expected active with max_minutes=60" $T expect=active max_minutes=60 -- PASS "limit 60 min"

echo "== missing heartbeat"
heartbeat ''
check "W9 no row, expected active"       $T expect=active   -- FAIL "no heartbeat has ever been recorded"
check "W10 no row, expected disabled"    $T expect=disabled -- PASS "no heartbeat ever"
heartbeat null
check "W11 row without a time, expected active" $T expect=active -- FAIL "no heartbeat has ever been recorded"

echo "== intentionally inactive"
heartbeat '3 days'
check "W12 off for 3 days, expected disabled" $T expect=disabled -- PASS "last run 4320.0 min ago"
check "W13 off for 3 days, expected active"   $T expect=active   -- FAIL "the schedule is not running"
$PSQL -q -d $E -X -c "select 1" >/dev/null
check "W14 0086 not applied, expected disabled" $E expect=disabled -- PASS "0086 is not applied"
check "W15 0086 not applied, expected active"   $E expect=active   -- FAIL "0086 is not applied"

echo "== other failures while the heartbeat is fresh"
heartbeat '-10 minutes'
check "W16 heartbeat in the future, expected active" $T expect=active -- FAIL "in the future"
heartbeat '2 minutes'
sql "insert into account_deletions (subject_id, requested_via, status, held_reason, requested_at) values (gen_random_uuid(), 'app', 'held', 'legal_hold', now())"
check "W17 fresh but a deletion needs attention, expected active" $T expect=active -- FAIL "1 deletion(s) need attention"
check "W18 same, expected disabled (fresh heartbeat still fails)" $T expect=disabled -- FAIL "ran 2.0 min ago"
sql "delete from account_deletions"

echo "== the caller must say what it expects"
check "W19 no expect"                    $T -- FAIL "say what you expect"
check "W20 expect=unset (the workflow default)" $T expect=unset -- FAIL "say what you expect"
check "W21 expect=yes"                   $T expect=yes -- FAIL "say what you expect"
check "W22 max_minutes=5"                $T expect=active max_minutes=5 -- FAIL "max_minutes must be"
check "W23 max_minutes=x"                $T expect=active max_minutes=x -- FAIL "max_minutes must be"

echo "== read only"
heartbeat '5 minutes'
before=$($PSQL -At -d $T -X -c "select md5(last_run_at::text) from deletion_worker")
$PSQL -d $T -X -q -v ON_ERROR_STOP=1 -v expect=active -c "set default_transaction_read_only = on" -f $CHECK >/dev/null 2>&1
after=$($PSQL -At -d $T -X -c "select md5(last_run_at::text) from deletion_worker")
n=$((n + 1))
[ "$before" = "$after" ] && echo "ok   W24 the check changes nothing" || { echo "FAIL W24 the heartbeat changed"; status=1; }

[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
