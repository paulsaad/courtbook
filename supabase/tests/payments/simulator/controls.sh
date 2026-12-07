#!/usr/bin/env bash
# The simulator must FAIL with its guards taken away (proves it can see the defects it is there to catch).
#   noguard        recording without locks, idempotency or unique references: S01a, S10a and the audits fail
#   norefundcheck  refunds recorded with any amount, any number of times: S13b, S14a, S20 fail
set -u
cd "$(dirname "$0")/../../../.."
status=0
for spec in "noguard:S01a S10a S01 SETTLED" "norefundcheck:S13b S13c S14a S14b S20"; do
  c=${spec%%:*}; out=$(CONTROL=$c bash supabase/tests/payments/simulator/sim.sh 2>&1); rc=$?
  miss=""; for s in ${spec#*:}; do echo "$out" | grep -qE "^FAIL $s " || miss="$miss $s"; done
  if [ $rc != 0 ] && [ -z "$miss" ]; then echo "ok   CONTROL $c caught (${spec#*:} fail)"; else echo "FAIL CONTROL $c not caught:$miss"; status=1; fi
done
exit $status
