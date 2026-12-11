#!/usr/bin/env bash
# Read-only finance reconciliation (campaign WS4): runs supabase/tools/finance_check.sql inside a READ ONLY transaction
# (the session default is read-only too), then rolls back. It cannot change a record: any write fails.
#
#   PSQL="sudo -u postgres psql" DB=courtbook_test bash supabase/tools/finance_check.sh
#   FORMAT=json ... (one JSON object per finding)      STALE_REFUND_DAYS=7  STALE_ATTEMPT_HOURS=48
#
# FINANCE_SQL: another query file, for the read-only self-test only (supabase/tests/finance/finance_check.sh).
# Exit: 0 no errors (warnings allowed), 1 errors found, 2 could not run.
# LOCAL ONLY: a database on this machine (socket or loopback). Pointing it at staging or production is a separate,
# explicit decision of Paul's and is refused here.
set -u
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-psql}; DB=${DB:-courtbook_test}
where=$($PSQL -At -X -d "$DB" -c "select coalesce(host(inet_server_addr()), 'local-socket')" 2>/dev/null) || { echo "cannot connect to $DB"; exit 2; }
case "$where" in local-socket|127.0.0.1|::1) ;; *) echo "refusing: $DB is on $where (local databases only)"; exit 2;; esac
out=$(PGOPTIONS="-c default_transaction_read_only=on" $PSQL -X -q -At -F'|' -d "$DB" -v ON_ERROR_STOP=1 \
        -v stale_refund_days="${STALE_REFUND_DAYS:-7}" -v stale_attempt_hours="${STALE_ATTEMPT_HOURS:-48}" \
        -c "begin transaction isolation level repeatable read read only" -f "${FINANCE_SQL:-supabase/tools/finance_check.sql}" -c "rollback" 2>&1) \
  || { echo "$out" | tail -5; echo "finance check could not run"; exit 2; }
out=$(echo "$out" | grep -vE '^(BEGIN|ROLLBACK)$' | grep -v '^$')
if [ "${FORMAT:-text}" = json ]; then
  echo "$out" | awk -F'|' 'NF>=4 { gsub(/"/, "\\\"", $4); printf "{\"check\":\"%s\",\"severity\":\"%s\",\"subject\":\"%s\",\"detail\":\"%s\"}\n", $1, $2, $3, $4 }'
else
  [ -n "$out" ] && echo "$out" | awk -F'|' '{ printf "%-5s %-7s %-40s %s\n", $1, $2, $3, $4 }'
fi
errors=$(echo "$out" | awk -F'|' '$2=="error"' | grep -c . ); warnings=$(echo "$out" | awk -F'|' '$2=="warning"' | grep -c .)
echo "finance check: $errors errors, $warnings warnings" >&2
[ "$errors" = 0 ]
