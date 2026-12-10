#!/usr/bin/env bash
# Review 10 Dec (R1, R2, R4, R5, R6): deterministic reproductions on a scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/club090/money_races.sh
# CONTROL=before: the desk functions as they were at ea6eaf35 (before the review): R1b, R2b, R2e and R4 must FAIL.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090; T=club090_races
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/money_races.mjs "$W/"
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
if [ "${CONTROL:-}" = before ]; then
  git show ea6eaf35:supabase/drafts/0141_club_money.sql \
    | awk '/^create or replace function (record_reception_payment|void_reception_payment|owner_money_entry|close_cash_session)\(/,/^end \$\$;/' \
    | $PSQL -X -q -d $T -v ON_ERROR_STOP=1 >/dev/null || { echo "could not load the old functions"; exit 2; }
  echo "CONTROL before: record/void/owner/close as at ea6eaf35"
fi
sudo -u postgres env RACE_DB=$T CONTROL=${CONTROL:-} PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node "$W/money_races.mjs"
