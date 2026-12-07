#!/usr/bin/env bash
# Reception money prototype: build, test.sql, races. Needs courtbook_test built from candidate 2 (run.sh on cand/080-2).
set -uo pipefail
cd "$(dirname "$0")"
./build.sh >/dev/null || exit 2
OUT=$(sudo -u postgres psql -X -d proto_club_roles -f test.sql 2>&1); echo "$OUT" | grep -E '^(FAIL|[0-9]+/)'
rc=0; echo "$OUT" | grep -q '^FAIL' && rc=1; echo "$OUT" | tail -1 | grep -Eq '^([0-9]+)/\1 passed$' || rc=1
./conc.sh | grep -E '^(FAIL|==)' || rc=1
CONTROL=nolock ./build.sh >/dev/null && sudo -u postgres psql -X -q -d proto_club_roles -f test.sql >/dev/null 2>&1
NL=$(./conc.sh); if echo "$NL" | grep -q "FAIL M1"; then echo "== control nolock: caught"; else echo "== control nolock: NOT CAUGHT"; rc=1; fi
./build.sh >/dev/null
[ $rc = 0 ] && echo "ALL GREEN" || echo "RED"; exit $rc
