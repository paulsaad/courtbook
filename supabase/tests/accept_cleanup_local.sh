#!/usr/bin/env bash
# The two staging acceptance scripts' clean-ups, rehearsed locally on scratch copies of courtbook_test (no browser, no
# staging): web_accept_fixtures_local.mjs (staging_web_accept.mjs) and deployed_accept_cleanup_local.mjs
# (staging_deployed_accept.mjs), each with its in-transaction ownership check, cascades, late rows and interruption.
#   PSQL="sudo -u postgres psql" bash supabase/tests/accept_cleanup_local.sh     (after run.sh)
set -u
cd "$(dirname "$0")"
rc=0
node web_accept_fixtures_local.mjs || rc=1
node deployed_accept_cleanup_local.mjs || rc=1
CONTROL=nocheck node deployed_accept_cleanup_local.mjs > /tmp/dep_cleanup_control.log 2>&1 && { echo "FAIL control: the clean-up without its real-person check still passed"; rc=1; } \
  || { grep -q "^FAIL D1" /tmp/dep_cleanup_control.log && echo "ok   control: without the real-person check, D1 fails" || { echo "FAIL control: did not fail at D1"; rc=1; }; }
exit $rc
