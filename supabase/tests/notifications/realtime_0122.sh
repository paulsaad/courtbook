#!/usr/bin/env bash
# 0122 (notifications Realtime): on a scratch copy of courtbook_test WITH a stand-in supabase_realtime publication (local
# databases have none): the migration publishes notifications only, re-runs change nothing, the checks pass, the undo
# removes it; and without the publication the migration does nothing. Delivery itself (Realtime + RLS) can only be
# seen on staging: docs/notifications/CONTRACT.md "Realtime", device steps. LOCAL ONLY.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_rt0120
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_rt0120" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
chk() { $PSQL -d $T -X -At -F'|' -c "set default_transaction_read_only = on" -f "$1" 2>&1 | grep '|' ; }
status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }; bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }
pub() { q "select coalesce(string_agg(tablename, ',' order by tablename), '-') from pg_publication_tables where pubname = 'supabase_realtime'"; }
mig() { $PSQL -d $T -X -q -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0122_notifications_realtime.sql >/dev/null 2>&1; echo $?; }

expect "T0 without the publication (local): the migration applies and does nothing" "$(mig)|$(q "select count(*) from pg_publication")" "0|0"
expect "T0b the preflight STOPs there (P1: no Realtime publication)" "$(chk supabase/live/realtime_0122_preflight.sql | grep '^P1' | cut -d'|' -f3)" "STOP"
q "create publication supabase_realtime" >/dev/null
expect "T1 the preflight passes with the publication" "$(chk supabase/live/realtime_0122_preflight.sql | awk -F'|' '$NF != "OK"' | wc -l)" "0"
# P3 counts permissive read policies only: a restrictive one (draft 128's closed-account rule) narrows reads and passes;
# a second permissive one (it would widen what Realtime may deliver) STOPs
q "drop policy if exists \"rt0122 restrictive probe\" on notifications; create policy \"rt0122 restrictive probe\" on notifications as restrictive for select to authenticated using (true)" >/dev/null
expect "T1b with a restrictive read policy as well, P3 still passes" "$(chk supabase/live/realtime_0122_preflight.sql | grep '^P3' | cut -d'|' -f3)" "OK"
q "create policy \"rt0122 permissive probe\" on notifications for select to authenticated using (true)" >/dev/null
expect "T1c control: a second permissive read policy STOPs P3" "$(chk supabase/live/realtime_0122_preflight.sql | grep '^P3' | cut -d'|' -f3)" "STOP"
q "drop policy \"rt0122 permissive probe\" on notifications; drop policy \"rt0122 restrictive probe\" on notifications" >/dev/null
expect "T2 the migration publishes notifications, and nothing else" "$(mig)|$(pub)" "0|notifications"
expect "T3 a re-run changes nothing" "$(mig)|$(pub)" "0|notifications"
expect "T4 the postcheck passes" "$(chk supabase/live/realtime_0122_postcheck.sql | awk -F'|' '$NF != "OK"' | wc -l)" "0"
expect "T5 the undo removes it; the postcheck then STOPs (Q1)" "$($PSQL -d $T -X -q -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0122_down.sql >/dev/null 2>&1; echo $?)|$(pub)|$(chk supabase/live/realtime_0122_postcheck.sql | grep '^Q1' | cut -d'|' -f3)" "0|-|STOP"
q "alter table notifications replica identity full" >/dev/null
expect "T6 control: a changed replica identity (would publish old rows) STOPs the preflight (P6)" "$(chk supabase/live/realtime_0122_preflight.sql | grep '^P6' | cut -d'|' -f3)" "STOP"
[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
