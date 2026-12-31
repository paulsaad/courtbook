#!/usr/bin/env bash
# WS7 (overnight 14 Dec): sustained.mjs (one club's desk and money, PROFILE=mixed) and multiclub_companion.mjs (the
# player side of Batroun, Tripoli and Cedars) at the same time, on ONE scratch copy of club090, for DURATION seconds.
# LOCAL ONLY.  PSQL="sudo -u postgres psql" DURATION=1800 OUT=/tmp/ws7 bash supabase/tests/club090/sustained_ws7.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_sustained; OUT=${OUT:-/tmp/ws7}; mkdir -p "$OUT"; chmod 777 "$OUT"
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/multiclub_companion.mjs "$W/"
# sustained.sh makes the scratch copy, then runs; the companion joins it as soon as the copy exists
( METRICS="$OUT/desk.json" DURATION=${DURATION:-120} PSQL="$PSQL" bash supabase/tests/club090/sustained.sh > "$OUT/desk.log" 2>&1; echo "desk exit $?" >> "$OUT/desk.log" ) &
for i in $(seq 1 120); do $PSQL -X -At -d $T -c "select count(*) from clubs" >/dev/null 2>&1 && break; sleep 1; done
sleep 5
sudo -u postgres env SUS_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} DURATION=$(( ${DURATION:-120} - 10 )) METRICS="$OUT/players.json" node "$W/multiclub_companion.mjs" > "$OUT/players.log" 2>&1
echo "players exit $?" >> "$OUT/players.log"
wait
rm -rf "$W"
tail -3 "$OUT/desk.log"; tail -2 "$OUT/players.log"
