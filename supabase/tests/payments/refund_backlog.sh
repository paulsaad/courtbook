#!/usr/bin/env bash
# 0118 (refund backlog) on a scratch copy of courtbook_test (run.sh builds it with 0118). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/refund_backlog.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_refund_backlog
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_refund_backlog" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
status=0; n=0
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }
has() { n=$((n + 1)); if echo "$2" | grep -q -- "$3"; then echo "ok   $1"; else echo "FAIL $1: wanted '$3' in [$2]"; status=1; fi; }
before=$(q "select other_provider_attempts, overdue_attempts, open_issues from payment_reconciliation_health('whish', '48 hours')")
q "delete from fee_charges" >/dev/null
$PSQL -q -d $T -X -At -c "select to_regprocedure('payment_refund_backlog(interval)') is not null" | grep -q t || { echo "0118 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
H="select refunds_overdue || '|' || coalesce(to_char(oldest_refund_due, 'YYYY-MM-DD'), '-') from payment_refund_backlog('48 hours')"
expect "B0 nothing owed back: 0" "$(q "$H")" "0|-"
ins() { q "insert into fee_charges (provider, provider_ref, amount, currency, collected, disposition, reason, refund_due_at $3)
           values ('whish', 'G-$1', 1, 'USD', true, '$2', 'unmatched', now() - interval '$4' $5)" >/dev/null; }
ins 1 refund_due "" "3 days" ""
ins 2 refund_due "" "1 hour" ""
ins 3 refunded ", refunded_at, refund_method, refund_reference, refund_amount" "5 days" ", now(), 'provider_portal', 'R-3', 1"
q "insert into fee_charges (provider, provider_ref, amount, currency, collected, disposition, reason, refund_due_at) values ('whish', 'G-4', 1, 'USD', false, 'refund_due', 'unmatched', now() - interval '9 days')" >/dev/null
expect "B1 one collected fee owed back for more than 48 hours (the recent one, the refunded one and the uncollected one do not count)" "$(q "$H" | cut -d'|' -f1)" "1"
expect "B2 the oldest still owed is the 3-day one" "$(q "select oldest_refund_due::date = (now() - interval '3 days')::date from payment_refund_backlog('48 hours')")" "t"
expect "B3 payment_reconciliation_health is unchanged (same answer, same five columns)" "$(q "select other_provider_attempts, overdue_attempts, open_issues from payment_reconciliation_health('whish', '48 hours')")|$(q "select pg_get_function_result('payment_reconciliation_health(text,interval)'::regprocedure) like '%refunds_overdue%'")" "$before|f"
has "B4 server only: a player cannot read the backlog" "$(q "set role authenticated; select * from payment_refund_backlog('48 hours')")" "permission denied"
has "B4b a signed-out visitor cannot either" "$(q "set role anon; select * from payment_refund_backlog('48 hours')")" "permission denied"
expect "B5 the service role can" "$(q "set role service_role; select refunds_overdue from payment_refund_backlog('48 hours')")" "1"
expect "B6 re-applying 0106 still works after 0118 (run.sh 106a's concern)" "$($PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0106_payment_reconciliation.sql >/dev/null 2>&1 && echo ok)" "ok"
[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"; exit $status
