#!/usr/bin/env bash
# C4: club money under concurrency, on a scratch copy of club090 (build.sh). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/club090/stress.sh
# CONTROL=prelock: the request-id lookup only BEFORE the booking lock (the first draft) — S1 must FAIL.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090; T=club090_stress
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
. supabase/tests/club090/draft_map.sh   # WS12: controls read the numbered file
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
if [ "${CONTROL:-}" = prelock ]; then
  o=$(sed -n '/^create or replace function record_reception_payment/,/^end \$\$;/p' $(draft_file supabase/drafts/0141_club_money.sql))
  mutate_text $T prelock "$o" "$(printf '%s\n' "$o" | sed '/-- 0141b: again under the booking lock/,/^  end if;$/d')"
  echo "CONTROL prelock: the request id is looked up only before the booking lock"
fi
mutation_required
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/stress.mjs "$W/"; trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
# node runs as the postgres OS user (local socket, peer authentication), from a copy it can read
sudo -u postgres env STRESS_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} N=${N:-24} node "$W/stress.mjs"
