#!/usr/bin/env bash
# WS7 (13 Dec): customer search under concurrent load (customers_load.mjs) on perf_scale's scaled copy of club090.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/perf/customers_load.sh
#   DURATION=60 READERS=8 WRITERS=2 (defaults). A capacity measurement with explicit budgets, kept out of the club090
#   matrix: its result depends on the machine (2 cores here); see docs/club/090/ADVERSARIAL-QUALIFICATION-090.md
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_perfscale
# REUSE=1: keep the scaled database between runs (a concurrency series); otherwise it is built and dropped
if [ "${REUSE:-}" = 1 ] && [ "$($PSQL -X -At -d postgres -c "select count(*) from pg_database where datname = '$T'")" = 1 ]; then echo "dataset: reused"
else KEEP_DB=1 PSQL="$PSQL" bash supabase/tests/club090/perf_scale.sh > /tmp/customers_load_dataset.log 2>&1 || { tail -5 /tmp/customers_load_dataset.log; echo "SETUP: dataset"; exit 2; }; fi
[ "${REUSE:-}" = 1 ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
echo "dataset: $($PSQL -X -At -d $T -c "select count(*) || ' bookings, ' || (select count(distinct guest_phone) from bookings) || ' distinct phones' from bookings")"
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/perf/customers_load.mjs "$W/"
sudo -u postgres env LOAD_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} DURATION=${DURATION:-60} READERS=${READERS:-8} WRITERS=${WRITERS:-2} node "$W/customers_load.mjs"
rc=$?; rm -rf "$W"; exit $rc
