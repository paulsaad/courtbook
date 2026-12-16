#!/usr/bin/env bash
# WS3 (overnight 16 Dec): every function a signed-in account can execute, called directly with the victim club's
# identifiers as six identities (adversarial_rpc_ws3.mjs). LOCAL ONLY: a scratch copy of club090 (build.sh), dropped after.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/adversarial_rpc_ws3.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_adv_rpc
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/adversarial_rpc_ws3.mjs "$W/"
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
OUT=${OUT:-/tmp/ws3-rpc.json}; touch "$OUT"; chmod 666 "$OUT"
sudo -u postgres env ADV_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} OUT=$OUT node "$W/adversarial_rpc_ws3.mjs"
