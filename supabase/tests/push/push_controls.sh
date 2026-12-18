#!/usr/bin/env bash
# Negative controls for push.sh: each planted fault must make its own checks FAIL.
#   takeover  another account takes a binding without proof  -> R6 and R8
#   noclear   a sync only when the count changes             -> B1
#   noguard   no handler around the dirty mark               -> F3
#   tokendelete  a token removes another account's registration (0124's rule, 0131 fixes it) -> R12b
#   noproof      a claim pauses the live owner and binds the claimant (before 0135) -> R12c
#   p801.sh oldlimits  limits counted in cascade-deleted challenge rows (F-801-A)  -> F1
#   push_off.sh nogate claim_push_work without the delivery switch                -> O2
#   push_off.sh regopen register_push_device accepting while off (A1, as #369)     -> O4
#   p801.sh oldmove    a moved token stays proven (F-801-B)                         -> F2a
#   p8f.sh nop8f       a disabled row can still be proven (0135, before 0156)         -> G1
set -u
cd "$(dirname "$0")/../../.."
fails=0
for pair in "takeover:R8 " "noclear:B1 " "noguard:F3 " "tokendelete:R12b " "noproof:R12c "; do
  c=${pair%%:*}; want=${pair#*:}
  out=$(CONTROL=$c bash supabase/tests/push/push.sh 2>&1)
  if echo "$out" | grep -q "^FAIL $want"; then echo "ok   CONTROL=$c is caught by ${want% }"; else echo "FAIL CONTROL=$c was NOT caught by ${want% }"; echo "$out" | grep -E "^FAIL|CONTROL" | sed 's/^/     /'; fails=1; fi
done
out=$(CONTROL=nogate bash supabase/tests/push/push_off.sh 2>&1)
if echo "$out" | grep -q "^FAIL O2 "; then echo "ok   push_off CONTROL=nogate is caught by O2"; else echo "FAIL push_off CONTROL=nogate was NOT caught by O2"; fails=$((fails + 1)); fi
out=$(CONTROL=regopen bash supabase/tests/push/push_off.sh 2>&1)
if echo "$out" | grep -q "^FAIL O4 "; then echo "ok   push_off CONTROL=regopen is caught by O4"; else echo "FAIL push_off CONTROL=regopen was NOT caught by O4"; fails=$((fails + 1)); fi
for pair in "oldlimits:F1 " "oldmove:F2a "; do
  c=${pair%%:*}; want=${pair#*:}
  out=$(CONTROL=$c bash supabase/tests/push/p801.sh 2>&1)
  if echo "$out" | grep -q "^FAIL $want"; then echo "ok   p801 CONTROL=$c is caught by ${want% }"; else echo "FAIL p801 CONTROL=$c was NOT caught by ${want% }"; fails=$((fails + 1)); fi
done
out=$(CONTROL=nop8f bash supabase/tests/push/p8f.sh 2>&1)
if echo "$out" | grep -q "^FAIL G1 "; then echo "ok   p8f CONTROL=nop8f is caught by G1"; else echo "FAIL p8f CONTROL=nop8f was NOT caught by G1"; fails=$((fails + 1)); fi
[ $fails = 0 ] && echo "push controls: every planted fault caught" || echo "push controls: FAILURES"
exit $fails
