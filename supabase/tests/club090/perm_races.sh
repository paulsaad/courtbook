#!/usr/bin/env bash
# WS4 (10 Dec night): a member removed or demoted while their write is in flight. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/club090/perm_races.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_praces
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/perm_races.mjs "$W/"
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
[ -n "${FIX_SQL:-}" ] && { $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -f "$FIX_SQL" >/dev/null || { echo "could not apply $FIX_SQL"; exit 2; }; echo "applied $FIX_SQL"; }
sudo -u postgres env RACE_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node "$W/perm_races.mjs"
