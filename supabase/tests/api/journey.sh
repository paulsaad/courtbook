#!/usr/bin/env bash
# Local API acceptance (start → script → stop). LOCAL ONLY. Default script: journey.mjs; SCRIPT=security.mjs for the security checks.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/api/journey.sh
set -u
SCRIPT=supabase/tests/api/${SCRIPT:-journey.mjs}
cd "$(dirname "$0")/../../.."
mkdir -p /tmp/courtbook-api   # a clean machine has no folder yet for the start log
bash supabase/tests/api/start.sh > /tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
chmod 644 /tmp/courtbook-api/env
# journey.mjs drives the RELEASED app's own reserve() (mobile/lib/reserve.ts in this tree: 0.7.x, the legacy doors).
# That client is a pre-switch client, so its journey runs with the door as 0133 applies it (open), whatever the base
# says (LEGACY_CLOSED=1, WS9). After the switch the same calls answer update_required: legacy/enforce.sh pins that.
if [ "$SCRIPT" = supabase/tests/api/journey.mjs ]; then
  sudo -u postgres psql -q -d courtbook_api -c "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null || exit 2
fi
# sudo drops the caller's environment: the two rehearsal settings a script may read are passed on explicitly
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" ${PUSH_VOLUME_LOST:+PUSH_VOLUME_LOST=$PUSH_VOLUME_LOST} ${CONTROL:+CONTROL=$CONTROL} node --experimental-transform-types --no-warnings \
  --import ./supabase/tests/api/register.mjs $SCRIPT; rc=$?
bash supabase/tests/api/stop.sh
exit $rc
