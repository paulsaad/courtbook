#!/usr/bin/env bash
# WS3 (overnight 16 Dec): escalation scenario chains (escalation_ws3.sql) on a scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/escalation_ws3.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_escalation
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-club090}" >/dev/null 2>&1 || { echo "needs club090 (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
out=$($PSQL -X -At -d $T -f supabase/tests/club090/escalation_ws3.sql 2>&1)
echo "$out" | grep -E "^(ok|FAIL|summary)|ERROR" 
echo "$out" | grep -q "^summary: .* 0 FAIL$" && echo "ESCALATION: PASS" || { echo "ESCALATION: FAIL"; exit 1; }
