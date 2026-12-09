#!/usr/bin/env bash
# WS8 (9 Dec): the 0136 preflight and postcheck (supabase/live/b080_0136_*.sql) on a scratch copy of courtbook_test,
# through the same runner the workflow uses (.github/scripts/run-check.sh, read-only session). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/legacy/restrict_checks.sh
# Sequence: door open → preflight STOPs; switch closed → preflight OK; staged 0136 applied → postcheck OK, and the
# preflight STOPs (already applied); a pending hold → preflight STOPs. Controls: postcheck before 0136 must STOP.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_restrict_checks
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
q() { $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
URL="postgresql:///$DB?host=/var/run/postgresql"
chk() { sudo -u postgres bash .github/scripts/run-check.sh "$URL" "supabase/live/b080_0136_$1.sql" status >/tmp/rc_$$.txt 2>&1 && echo pass || echo stop; }
status=0; n=0
expect() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; sed 's/^/     /' /tmp/rc_$$.txt; status=1; fi; }
# the staging marker the checks read
q "create schema if not exists staging_meta; create table if not exists staging_meta.applied (name text primary key)"
q "insert into staging_meta.applied select regexp_replace(f, '\.sql$', '') from unnest(array['0132_payment_state.sql', '0133_legacy_booking_expand.sql']) f on conflict do nothing"
expire() { q "update bookings set status = 'expired' where status = 'pending'; update payments set status = 'expired' where status = 'pending'" >/dev/null; }
expire
q "update app_settings set value = 'allowed' where key = 'legacy_booking'"
expect "X1 door open: the preflight stops" "$(chk preflight)" stop
q "update app_settings set value = 'refused' where key = 'legacy_booking'"
expect "X2 switch closed, 0133 applied, no pending hold: the preflight passes" "$(chk preflight)" pass
expect "X3 CONTROL: the postcheck before 0136 stops" "$(chk postcheck)" stop
# one future hold made live again (its slot still free): a hold in flight at the moment of the restrict
q "update bookings b set status = 'pending', hold_expires_at = now() + interval '10 minutes'
    where b.id = (select x.id from bookings x where x.status = 'expired' and x.start_at > now() + interval '1 day'
                    and not exists (select 1 from bookings y where y.court_id = x.court_id and y.status in ('pending', 'confirmed')
                                      and tstzrange(y.start_at, y.end_at) && tstzrange(x.start_at, x.end_at))
                  order by x.start_at limit 1)" >/dev/null
expect "X4 a hold still pending: the preflight stops" "$(chk preflight)" stop
expire
$PSQL -d $DB -X -q -v ON_ERROR_STOP=1 -1 -f supabase/staged/0136_legacy_booking_restrict.sql >/dev/null || { echo "FAIL 0136 did not apply"; exit 1; }
q "insert into staging_meta.applied values ('0136_legacy_booking_restrict')"
expect "X5 after 0136: the postcheck passes" "$(chk postcheck)" pass
expect "X6 after 0136: the preflight stops (already applied)" "$(chk preflight)" stop
$PSQL -d $DB -X -q -v ON_ERROR_STOP=1 -1 -f supabase/staged/0136_down.sql >/dev/null || { echo "FAIL 0136_down did not apply"; exit 1; }
q "delete from staging_meta.applied where name like '0136_%'"
expect "X7 after 0136_down: the postcheck stops again (the undo is visible to the check)" "$(chk postcheck)" stop
rm -f /tmp/rc_$$.txt
echo; [ $status = 0 ] && echo "PASSED $n of $n" || echo "FAILED"
exit $status
