#!/usr/bin/env bash
# 0130 apply → undo → re-apply on a database holding bookings made through reserve_quoted: the undo removes only the
# five functions, every booking and payment survives unchanged, the previous functions keep working, re-apply works.
#   PSQL="sudo -u postgres psql" bash supabase/tests/price/price_undo.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_price_undo; status=0
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -c 'set client_min_messages to warning' -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "MIGRATION FAILED: $f"; exit 2; }; done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
P=c1300000-0000-4000-8000-0000000000aa
q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
check() { if echo "$2" | tr "\n" " " | sed "s/ $//" | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$P';"; }
S="((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '3 day 10 hours') at time zone 'Asia/Beirut')"
$PSQL -q -d $DB -c "insert into auth.users (id, phone) values ('$P', '+96172130099')" >/dev/null
C=$($PSQL -At -d $DB -c "select id from courts where name = 'Padel 1'")
R=$(q "$(as) select reserve_quoted('$C', $S, $S + interval '1 hour', gen_random_uuid(), booking_quote('$C', $S, $S + interval '1 hour'))->>'result';")
check "U1 a hold made through reserve_quoted" "$R" "^held$"
SNAP() { q "select md5(string_agg(b.id || b.status || b.price_usd || b.fee_usd || coalesce(p.total_usd::text, '') || coalesce(p.status::text, ''), ',' order by b.id)) from bookings b left join payments p on p.booking_id = b.id;"; }
B0=$(SNAP)
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0130_down.sql >/dev/null || { echo "FAIL undo did not apply"; exit 1; }
check "U2 undo: the five functions are gone" "$(q "select count(*) from pg_proc where proname in ('reserve_quoted', 'booking_quote', 'booking_recorded_quote', 'quote_money_equal', 'replay_result');")" "^0$"
check "U3 undo: bookings and payments unchanged" "$(SNAP)" "^$B0$"
check "U4 undo: hold_slot still works (previous builds)" "$(q "$(as) select (hold_slot((select club_id from courts where id = '$C'), '$C', $S + interval '2 hours', $S + interval '3 hours', gen_random_uuid())).booking_id is not null;")" "^t$"
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0130_price_acceptance.sql >/dev/null || { echo "FAIL re-apply"; exit 1; }
check "U5 re-apply: reserve_quoted works again" "$(q "$(as) select reserve_quoted('$C', $S + interval '4 hours', $S + interval '5 hours', gen_random_uuid(), booking_quote('$C', $S + interval '4 hours', $S + interval '5 hours'))->>'result';")" "^held$"
[ $status = 0 ] && echo "price undo: all checks passed" || echo "price undo: FAILURES"
exit $status
