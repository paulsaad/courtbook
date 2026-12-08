#!/usr/bin/env bash
# Negative controls for price.sh: each planted fault must make its own checks FAIL (so the checks are sharp).
#   nocheck  the recorded price is not compared with the accepted quote          -> Q2a, Q7a, Q15a
#   nosub    a price change answers without undoing the reservation (records kept) -> Q2b, Q7b
#   PSQL="sudo -u postgres psql" bash supabase/tests/price/price_controls.sh
set -u
cd "$(dirname "$0")/../../.."
fails=0
for pair in "nocheck:Q2a Q7a Q15a" "nosub:Q2b Q7b"; do
  c=${pair%%:*}; wants=${pair#*:}
  out=$(CONTROL=$c bash supabase/tests/price/price.sh 2>&1)
  for want in $wants; do
    if echo "$out" | grep -q "^FAIL $want "; then echo "ok   CONTROL=$c is caught by $want"; else echo "FAIL CONTROL=$c was NOT caught by $want"; fails=1; fi
  done
done
[ $fails = 0 ] && echo "price controls: every planted fault caught" || echo "price controls: FAILURES"
exit $fails
