#!/usr/bin/env bash
# PROTOTYPE: runs everything. Needs courtbook_test built by supabase/tests/run.sh (the candidate's chain).
#   1. test.sql on a clean build: every check passes
#   2. each planted fault (CONTROL) makes the checks that guard it fail
#   3. conc.sh (§13 races) passes; with the membership lock removed (CONTROL=nolock) its ordering checks fail
set -uo pipefail
cd "$(dirname "$0")"
rc=0
run(){ ./build.sh >/dev/null && sudo -u postgres psql -X -d proto_club_roles -f test.sql 2>&1 | grep -E '^(PASS|FAIL|[0-9]+/)'; }
echo "== clean"; OUT=$(run); echo "$OUT" | grep -E '^(FAIL|[0-9]+/)'
echo "$OUT" | grep -q '^FAIL' && rc=1
echo "$OUT" | tail -1 | grep -Eq '^([0-9]+)/\1 passed$' || rc=1
declare -A WANT=( [nomin]="R5 |M6 |R10 " [silent]="A2 " [reuse]="I5 |I10 " [noowner]="O5 " )
for c in "${!WANT[@]}"; do
  OUT=$(CONTROL=$c run)
  if echo "$OUT" | grep -E '^FAIL' | grep -Eq "FAIL (${WANT[$c]})"; then echo "== control $c: caught ($(echo "$OUT" | grep -c '^FAIL') checks fail)";
  else echo "== control $c: NOT CAUGHT"; rc=1; fi
done
echo "== races"; ./conc.sh | grep -E '^(FAIL|==)' || rc=1
NL=$(CONTROL=nolock ./conc.sh); if echo "$NL" | grep -q "FAIL C1: nothing relying"; then echo "== control nolock: caught"; else echo "== control nolock: NOT CAUGHT"; rc=1; fi
./build.sh >/dev/null   # leave a clean prototype database
[ $rc = 0 ] && echo "ALL GREEN" || echo "RED"
exit $rc
