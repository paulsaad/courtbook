#!/usr/bin/env bash
# Negative control for m1_0123.sh: a planted money change in club_cancel_booking must make I1 FAIL (so I1 is sharp).
#   PSQL="sudo -u postgres psql" bash supabase/tests/integration/m1_0123_controls.sh
set -u
cd "$(dirname "$0")/../../.."
out=$(CONTROL=money bash supabase/tests/integration/m1_0123.sh 2>&1)
if echo "$out" | grep -q "^FAIL I1 outcomes differ"; then echo "ok   CONTROL=money is caught by I1"; exit 0; fi
echo "FAIL CONTROL=money was NOT caught by I1"; echo "$out" | grep -E "^(FAIL|ok)" | sed 's/^/     /'; exit 1
