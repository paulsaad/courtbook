#!/usr/bin/env bash
# Sustained simulation of the 0.9.0 club desk (sustained.mjs) on a scratch copy of club090 (build.sh). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" DURATION=1200 bash supabase/tests/club090/sustained.sh     (default 120 s)
#   CONTROL=money    booking_money ignores waivers (a defect in the money read) → I2 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_sustained
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/sustained.mjs "$W/"
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
if [ "${CONTROL:-}" = money ]; then   # a booking's money ignores waivers (a defect in the money read) → I2 must fail
  mutate_fn $T booking_money "'waiver'" "'zz_waiver'"
  echo "CONTROL money: booking_money ignores waivers"
fi
mutation_required
# Campaign IV (WS8): PROFILE=mixed|booking|financial|roles|config  SEED=<n>  METRICS=<json file>  FAILING_SEEDS=<file>
[ -n "${METRICS:-}" ] && { touch "$METRICS"; chmod 666 "$METRICS"; }; [ -n "${FAILING_SEEDS:-}" ] && { touch "$FAILING_SEEDS"; chmod 666 "$FAILING_SEEDS"; }
sudo -u postgres env SUS_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} DURATION=${DURATION:-120} CHECK=${CHECK:-15} PROFILE=${PROFILE:-mixed} SEED=${SEED:-1} \
  METRICS=${METRICS:-} FAILING_SEEDS=${FAILING_SEEDS:-} ${PLAYERS:+PLAYERS=$PLAYERS} node "$W/sustained.mjs"
