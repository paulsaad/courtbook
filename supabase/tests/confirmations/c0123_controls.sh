#!/usr/bin/env bash
# Negative controls for c0123.sh: each planted fault must make its own check FAIL (so the check is sharp).
#   noledger  the ledger is not unique and the writer does not rely on it  -> C3b
#   keyshare  recovery does not exclude another recovery run               -> C3
#   noskip    recovery waits for a busy booking instead of skipping it      -> C11a
#   starve    recovery as reviewed at fedafa7c (no back-off, one candidate) -> V2
#   PSQL="sudo -u postgres psql" bash supabase/tests/confirmations/c0123_controls.sh
set -u
cd "$(dirname "$0")/../../.."
fails=0
for pair in "noledger:C3b" "keyshare:C3 " "noskip:C11a" "starve:V2 "; do
  c=${pair%%:*}; want=${pair#*:}
  out=$(CONTROL=$c bash supabase/tests/confirmations/c0123.sh 2>&1)
  if echo "$out" | grep -q "^FAIL $want"; then echo "ok   CONTROL=$c is caught by ${want% }"; else echo "FAIL CONTROL=$c was NOT caught by ${want% }"; echo "$out" | grep -E "^FAIL|CONTROL" | sed 's/^/     /'; fails=1; fi
done
[ $fails = 0 ] && echo "c0123 controls: every planted fault caught" || echo "c0123 controls: FAILURES"
exit $fails
