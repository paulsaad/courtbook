#!/usr/bin/env bash
# Operational health checks (campaign WS9): supabase/tools/health/health.sql, then the read-only finance check, both in
# READ ONLY transactions. LOCAL databases only (staging and production need Paul's separate decision).
#   PSQL="sudo -u postgres psql" DB=courtbook_test bash supabase/tools/health/health.sh
# Exit: 0 nothing failing (warnings allowed), 1 something failing, 2 could not run.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=${DB:-courtbook_test}
where=$($PSQL -At -X -d "$DB" -c "select coalesce(host(inet_server_addr()), 'local-socket')" 2>/dev/null) || { echo "cannot connect to $DB"; exit 2; }
case "$where" in local-socket|127.0.0.1|::1) ;; *) echo "refusing: $DB is on $where (local databases only)"; exit 2;; esac
out=$(PGOPTIONS="-c default_transaction_read_only=on" $PSQL -X -q -At -F'|' -d "$DB" -v ON_ERROR_STOP=1 \
  -c "begin transaction read only" -f supabase/tools/health/health.sql -c rollback 2>&1) || { echo "$out" | tail -5; exit 2; }
out=$(echo "$out" | grep "|" | grep -vE "^(t|f)\|")
fin=$(PSQL="$PSQL" DB="$DB" bash supabase/tools/finance_check.sh 2>&1 >/dev/null | tail -1)
ferr=$(echo "$fin" | grep -oE '[0-9]+ errors' | grep -oE '[0-9]+'); fwarn=$(echo "$fin" | grep -oE '[0-9]+ warnings' | grep -oE '[0-9]+')
fs=ok; [ "${fwarn:-0}" -gt 0 ] && fs=warn; [ "${ferr:-1}" -gt 0 ] && fs=fail
out=$(printf '%s\nfinance|records consistent (finance_check)|%s|%s errors, %s warnings|FC01–FC09\n' "$out" "$fs" "${ferr:-?}" "${fwarn:-?}")
echo "$out" | sort -t'|' -k3,3 -s | awk -F'|' '{ printf "%-5s %-14s %-44s %-8s %s\n", toupper($3) == "N/A" ? "n/a" : toupper($3), $1, $2, $4, $5 }'
fails=$(echo "$out" | awk -F'|' '$3 == "fail"' | grep -c .)
echo "health: $fails failing, $(echo "$out" | awk -F'|' '$3 == "warn"' | grep -c .) warnings" >&2
[ "$fails" = 0 ]
