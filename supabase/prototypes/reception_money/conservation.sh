#!/usr/bin/env bash
# WS7: ledger conservation under 600 random operations (conservation.sql), on a freshly built proto_club_roles.
#   bash supabase/prototypes/reception_money/conservation.sh [seed]          (courtbook_test built from candidate 2)
#   CONTROL=before  the schema as of fb861573 (before the WS7 fix): seed 7 must FAIL C2 and C7
set -uo pipefail
cd "$(dirname "$0")"
if [ "${CONTROL:-}" = before ]; then
  old=$(mktemp); git show fb861573:supabase/prototypes/reception_money/schema.sql > "$old" || exit 2; chmod 644 "$old"
  CONTROL= SCHEMA=$old ./build.sh >/dev/null || exit 2; rm -f "$old"; echo "CONTROL before: booking_money and void as of fb861573"
else ./build.sh >/dev/null || exit 2; fi
out=$(sudo -u postgres psql -X -q -At -d proto_club_roles -v seed="${1:-424242}" -f conservation.sql 2>&1 | grep -v '^$')
echo "$out"
[ "${CONTROL:-}" = before ] && CONTROL= ./build.sh >/dev/null
echo "$out" | tail -1 | grep -q "CONSERVATION: PASS"
