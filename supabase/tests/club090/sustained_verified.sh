#!/usr/bin/env bash
# A sustained round (sustained.mjs) whose database is KEPT until an independent check (verify_round.sql, raw tables,
# written apart from the simulator's invariants) has read it, then dropped. LOCAL ONLY. Same variables as sustained.sh,
# plus VERIFY_OUT=<file> for the verifier's lines.
#   PSQL="sudo -u postgres psql" DURATION=1800 PROFILE=chaos SEED=390117 bash supabase/tests/club090/sustained_verified.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_sus_verified
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/sustained.mjs "$W/"
KEEP=""; trap '[ -n "$KEEP" ] || $PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
[ -n "${METRICS:-}" ] && { touch "$METRICS"; chmod 666 "$METRICS"; }; [ -n "${FAILING_SEEDS:-}" ] && { touch "$FAILING_SEEDS"; chmod 666 "$FAILING_SEEDS"; }
sudo -u postgres env SUS_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} DURATION=${DURATION:-120} CHECK=${CHECK:-15} PROFILE=${PROFILE:-mixed} SEED=${SEED:-1} \
  METRICS=${METRICS:-} FAILING_SEEDS=${FAILING_SEEDS:-} ${PLAYERS:+PLAYERS=$PLAYERS} node "$W/sustained.mjs"; rc=$?
echo "== independent verification of the database the round left (verify_round.sql)"
out=$($PSQL -X -At -d $T -f supabase/tests/club090/verify_round.sql 2>&1 | grep -E '^V[0-9]+|ERROR')
echo "$out"; [ -n "${VERIFY_OUT:-}" ] && echo "$out" > "$VERIFY_OUT"
bad=$(echo "$out" | grep -E '^V([0-9]|1[0-2])[a-z]? [^|]*\|[1-9]' | grep -v "^V12b" ; echo "$out" | grep ERROR)
[ -z "$bad" ] && echo "INDEPENDENT VERIFICATION: PASS" || { echo "INDEPENDENT VERIFICATION: FAIL"; rc=1
  # keep the evidence (16 Dec: R3's single V4 entry was lost with the dropped database)
  K="club090_sus_failed_${SEED:-1}"; $PSQL -X -q -d postgres -c "drop database if exists $K" -c "alter database $T rename to $K" >/dev/null 2>&1 && { KEEP=1; echo "database kept as $K"; }; }
exit $rc
