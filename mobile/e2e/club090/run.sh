#!/usr/bin/env bash
# Native club workspace against Main's 0.9.0 drafts on the LOCAL disposable API. PORTAL is a checkout of Main's
# club/090-portal (the drafts are not on this branch): it builds club090 there (build.sh: migrations + seed + drafts
# 0140–0142 + synthetic fixture), serves it through the local API, and runs e2e/club090/journeys.mjs with the app's
# own server source. LOCAL ONLY.
#   PORTAL=/path/to/club-090-portal PSQL="sudo -u postgres psql" bash mobile/e2e/club090/run.sh
set -u
cd "$(dirname "$0")/../../.."
ROOT=$PWD
PORTAL=${PORTAL:?PORTAL=<checkout of club/090-portal>}
PSQL=${PSQL:-psql}
echo "drafts from $(git -C "$PORTAL" rev-parse --short HEAD) ($(git -C "$PORTAL" log -1 --format=%s | cut -c1-60))"
(cd "$PORTAL" && PSQL="$PSQL" bash supabase/tests/club090/build.sh club090) || { echo "SETUP: club090 did not build"; exit 2; }
# 13 Dec: AFTER_SQL = a reviewed proposal applied on top of the built drafts (e.g. Main's F-R1 file), for a trial only
if [ -n "${AFTER_SQL:-}" ]; then echo "trial: applying $AFTER_SQL ($(sha256sum "$AFTER_SQL" | cut -c1-12))"; $PSQL -X -q -d club090 -v ON_ERROR_STOP=1 -f "$AFTER_SQL" >/dev/null || { echo "SETUP: $AFTER_SQL did not apply"; exit 2; }; fi
$PSQL -X -q -d postgres -c "drop database if exists courtbook_test" -c "create database courtbook_test template club090" >/dev/null 2>&1 || exit 2
mkdir -p /tmp/courtbook-api
(cd "$PORTAL" && PSQL="$PSQL" bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1) || { cat /tmp/courtbook-api/start.log; exit 2; }
trap '(cd "$PORTAL" && bash supabase/tests/api/stop.sh >/dev/null 2>&1)' EXIT
. /tmp/courtbook-api/env
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
sudo -u postgres env PORTAL="$PORTAL" PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" SUSTAIN_MIN="${SUSTAIN_MIN:-30}" node --experimental-transform-types --no-warnings \
  --import ./supabase/tests/api/register.mjs mobile/e2e/club090/${JOURNEY:-journeys.mjs}
