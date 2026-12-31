#!/usr/bin/env bash
# Every M1 planted failure must be CAUGHT: each CONTROL run must exit non-zero, and fail exactly the checks named.
set -u
cd "$(dirname "$0")/../../.."
status=0
expect_fail() {  # <script> <CONTROL> <check that must fail>
  out=$(CONTROL=$2 bash "$1" 2>&1); rc=$?
  if [ $rc -ne 0 ] && echo "$out" | grep -q "^FAIL $3"; then echo "ok   CONTROL=$2 is caught by $3"
  else echo "FAIL CONTROL=$2 was not caught by $3 (exit $rc)"; echo "$out" | grep -E "^(FAIL|M1:)" | sed 's/^/     /'; status=1; fi
}
expect_fail supabase/tests/m1/m1.sh invoker "G1 "
expect_fail supabase/tests/m1/m1.sh policy  "R1 SA"
expect_fail supabase/tests/m1/m1.sh cancel  "R5 "
expect_fail supabase/tests/m1/no_reopen.sh plant ".*redefines courts_keep_booked_active"
exit $status
