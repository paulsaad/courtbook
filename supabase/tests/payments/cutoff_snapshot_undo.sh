#!/usr/bin/env bash
# 0127 forward and back (recovery rehearsal): apply, record, undo (today's behaviour returns exactly, signatures and
# grants unchanged), re-apply (existing rows marked 'migration'). On a scratch copy of courtbook_test. LOCAL / CI.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_cutoff_undo; status=0; n=0
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_cutoff_undo" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
app() { $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f "$1" >/dev/null 2>&1 && echo ok || echo failed; }
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }
SIG="select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')->' || pg_get_function_result(p.oid) || ' ' || coalesce(array_to_string(p.proacl, ','), ''), ' | ' order by p.proname) from pg_proc p join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public' where p.proname in ('settle_payment_on_cancel', 'cancel_booking', 'club_cancel_booking', 'my_booking', 'my_bookings_money')"
expect "U0 0127 applies on top of the chain (idempotent)" "$(app supabase/migrations/0127_booking_cutoff_snapshot.sql)" "ok"
S1=$(q "$SIG")
expect "U1 undo applies" "$(app supabase/rollback/0127_down.sql)" "ok"
expect "U2 after undo: no 0127 column, trigger or reference left in the five functions" \
  "$(q "select count(*) from information_schema.columns where table_name = 'bookings' and column_name like 'cancel_cutoff%'")/$(q "select count(*) from pg_trigger where tgname = 'bookings_record_cutoff'")/$(q "select count(*) from pg_proc where proname in ('settle_payment_on_cancel', 'cancel_booking', 'club_cancel_booking', 'my_booking', 'my_bookings_money') and prosrc like '%least(b.cancel_cutoff_hours%'")" "0/0/0"
expect "U3 signatures, results and grants of the five functions are the same before and after undo" "$(q "$SIG")" "$S1"
expect "U4 after undo the three refund decisions read the club's current cutoff again (the pre-0127 rule)" \
  "$(for f in settle_payment_on_cancel cancel_booking club_cancel_booking; do q "select prosrc ~ 'select cancel_cutoff_hours into (v_)?cutoff from clubs where id = b.club_id;' from pg_proc where proname = '$f'"; done | tr '\n' ' ')" "t t t "
expect "U5 re-applying 0127 after the undo works" "$(app supabase/migrations/0127_booking_cutoff_snapshot.sql)" "ok"
expect "U6 ... and every booking then present is marked 'migration' (no invented history)" "$(q "select count(*) filter (where cancel_cutoff_source is distinct from 'migration') from bookings")" "0"
echo "$n checks, status $status"; exit $status
