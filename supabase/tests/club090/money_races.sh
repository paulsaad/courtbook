#!/usr/bin/env bash
# Review 10 Dec (R1, R2, R4, R5, R6): deterministic reproductions on a scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/club090/money_races.sh
# CONTROL=before: the desk functions as they were at ea6eaf35 (before the review): R1a must FAIL (13 Dec: the old functions
# fail at the first request-id checks, so the later R1b, R2b, R2e and R4 are not reached; controls/run.sh checks R1a).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090; T=club090_races
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/money_races.mjs "$W/"
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
if [ "${CONTROL:-}" = before ]; then
  old=$(git show ea6eaf35:supabase/drafts/0141_club_money.sql | awk '/^create or replace function (record_reception_payment|void_reception_payment|owner_money_entry|close_cash_session)\(/,/^end \$\$;/')
  [ -n "$old" ] || mut_fail "before: the ea6eaf35 functions are not readable"
  sig="select md5(string_agg(oid::regprocedure::text || md5(pg_get_functiondef(oid)), '|' order by oid)) from pg_proc where proname in ('record_reception_payment', 'void_reception_payment', 'owner_money_entry', 'close_cash_session')"
  was=$($PSQL -X -At -d $T -c "$sig")
  mutate_sql $T before "$old" "select ($sig) <> '$was'"
  echo "CONTROL before: record/void/owner/close as at ea6eaf35"
fi
mutation_required
sudo -u postgres env RACE_DB=$T CONTROL=${CONTROL:-} PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node "$W/money_races.mjs"
