#!/usr/bin/env bash
# Read-only finance report (9 Dec, WS5): supabase/tools/finance_report.sql in a READ ONLY transaction, then
# finance_check.sh's findings counted by check. LOCAL ONLY, like finance_check.sh.
#   PSQL="sudo -u postgres psql" DB=courtbook_test bash supabase/tools/finance_report.sh
set -u
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}; DB=${DB:-courtbook_test}
where=$($PSQL -At -X -d "$DB" -c "select coalesce(host(inet_server_addr()), 'local-socket')" 2>/dev/null) || { echo "cannot connect to $DB"; exit 2; }
case "$where" in local-socket|127.0.0.1|::1) ;; *) echo "refusing: $DB is on $where (local databases only)"; exit 2;; esac
echo "MatchSlot finance report — $(date -u '+%Y-%m-%d %H:%M UTC') — database $DB — last 30 days"
PGOPTIONS="-c default_transaction_read_only=on" $PSQL -X -q -d "$DB" -v ON_ERROR_STOP=1 \
  -c "begin transaction isolation level repeatable read read only" -f supabase/tools/finance_report.sql -c "rollback" 2>&1 | grep -vE '^(BEGIN|ROLLBACK)$' \
  || { echo "report could not run"; exit 2; }
echo "== 6. Findings (finance_check.sql: errors mean the records contradict each other)"
PSQL="$PSQL" DB="$DB" bash supabase/tools/finance_check.sh 2>&1 | awk '/^finance check:/ {print; next} {c[$1" "$2]++} END {for (k in c) printf "%-16s %d\n", k, c[k]}'
