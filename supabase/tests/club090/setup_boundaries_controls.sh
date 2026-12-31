#!/usr/bin/env bash
# The negative controls of setup_boundaries.sh: each planted defect must make the named checks FAIL (a setup failure or
# an unrelated failure does not count). LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/setup_boundaries_controls.sh
set -u
cd "$(dirname "$0")/../../.."
st=0
for row in "generic:S9" "selfowner:P1" "guard:D3" "od3:F1" "exempt:X1" "exempt:X2" "demo:X3" "demo:X4"; do
  c=${row%%:*}; want=${row#*:}
  out=$(CONTROL=$c bash supabase/tests/club090/setup_boundaries.sh 2>&1)
  if echo "$out" | grep -q "control text not found\|^SETUP:"; then echo "FAIL control $c: not installed"; st=1; continue; fi
  failed=$(echo "$out" | grep -oE '^FAIL [A-Z][0-9]+' | awk '{print $2}' | sort -u | tr '\n' ' ')
  if echo " $failed" | grep -q " $want "; then echo "ok   control $c caught by $want (failed: $failed)"; else echo "FAIL control $c: $want did not fail (failed: $failed)"; st=1; fi
done
[ $st = 0 ] && echo "SETUP BOUNDARY CONTROLS: PASS" || echo "SETUP BOUNDARY CONTROLS: FAIL"; exit $st
