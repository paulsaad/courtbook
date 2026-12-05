#!/usr/bin/env bash
# Payment readiness draft (supabase/drafts/payment_refund_backlog.sql) on a scratch copy of courtbook_test. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/refund_backlog.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_refund_backlog; DRAFT=supabase/drafts/payment_refund_backlog.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_refund_backlog" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
status=0; n=0
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }
has() { n=$((n + 1)); if echo "$2" | grep -q -- "$3"; then echo "ok   $1"; else echo "FAIL $1: wanted '$3' in [$2]"; status=1; fi; }
before=$(q "select other_provider_attempts, overdue_attempts, open_issues from payment_reconciliation_health('whish', '48 hours')")
q "delete from fee_charges" >/dev/null
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -f $DRAFT >/dev/null 2>&1 || { echo "the draft does not apply"; exit 2; }
H="select refunds_overdue || '|' || coalesce(to_char(oldest_refund_due, 'YYYY-MM-DD'), '-') from payment_reconciliation_health('whish', '48 hours')"
expect "B0 nothing owed back: 0" "$(q "$H")" "0|-"
ins() { q "insert into fee_charges (provider, provider_ref, amount, currency, collected, disposition, reason, refund_due_at $3)
           values ('whish', 'G-$1', 1, 'USD', true, '$2', 'unmatched', now() - interval '$4' $5)" >/dev/null; }
ins 1 refund_due "" "3 days" ""
ins 2 refund_due "" "1 hour" ""
ins 3 refunded ", refunded_at, refund_method, refund_reference, refund_amount" "5 days" ", now(), 'provider_portal', 'R-3', 1"
q "insert into fee_charges (provider, provider_ref, amount, currency, collected, disposition, reason, refund_due_at) values ('whish', 'G-4', 1, 'USD', false, 'refund_due', 'unmatched', now() - interval '9 days')" >/dev/null
expect "B1 one collected fee owed back for more than 48 hours (the recent one, the refunded one and the uncollected one do not count)" "$(q "$H" | cut -d'|' -f1)" "1"
expect "B2 the oldest still owed is the 3-day one" "$(q "select oldest_refund_due::date = (now() - interval '3 days')::date from payment_reconciliation_health('whish', '48 hours')")" "t"
expect "B3 the columns it had are unchanged" "$(q "select other_provider_attempts, overdue_attempts, open_issues from payment_reconciliation_health('whish', '48 hours')")" "$before"
has "B4 still server only: a player cannot call it" "$(q "set role authenticated; select * from payment_reconciliation_health('whish', '48 hours')")" "permission denied"
expect "B5 the service role can" "$(q "set role service_role; select refunds_overdue from payment_reconciliation_health('whish', '48 hours')")" "1"
[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"; exit $status
