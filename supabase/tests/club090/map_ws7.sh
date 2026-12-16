#!/usr/bin/env bash
# WS3 (overnight 16 Dec): the club map point lifecycle (map_ws7.sql) on a scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/map_ws7.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_map
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-club090}" >/dev/null 2>&1 || { echo "needs club090 (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
out=$($PSQL -X -At -d $T -f supabase/tests/club090/map_ws7.sql 2>&1)
echo "$out" | grep -E "^(ok|FAIL|summary)|ERROR" 
echo "$out" | grep -q "^summary: .* 0 FAIL$" && echo "MAP: PASS" || { echo "MAP: FAIL"; exit 1; }
