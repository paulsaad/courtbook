#!/usr/bin/env bash
# 0175 applied while people use the app (28 Dec): it locks every public table for a moment. Real sessions, LOCAL ONLY.
#   T1 a booking transaction is open: the apply waits at most 5 s, then fails WHOLE (nothing of it is left), and the booking
#      commits undisturbed; applying again afterwards works
#   T2 with bookings and reads running all the time, the apply either succeeds or fails whole; no player's request fails,
#      and the longest wait of a request is reported
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/apply_under_traffic.sh      (needs courtbook_test: run.sh)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=closed_traffic; M=supabase/migrations/0175_closed_account_reads.sql
q() { $PSQL -X -q -At -d $T -v ON_ERROR_STOP=1 -c "$1"; }
fp() { $PSQL -X -At -d $T -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep '^schema ' | cut -d' ' -f2; }
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template courtbook_test" >/dev/null 2>&1 || exit 2
trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
[ "$(q "select to_regprocedure('private.request_gate()') is not null")" = t ] && { $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0175_down.sql >/dev/null 2>&1 || exit 2; q "drop schema private cascade" >/dev/null 2>&1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1${3:+  [$3]}"; pass=$((pass+1)); else echo "FAIL $1 — $3"; fail=$((fail+1)); fi; }
before=$(fp); row=$(q "select id from bookings limit 1"); [ -n "$row" ] || { echo "no booking in courtbook_test"; exit 2; }
$PSQL -X -q -At -d $T -c begin -c "update bookings set guest_name = coalesce(guest_name, '') where id = '$row'" -c "select pg_sleep(9)" -c commit >/tmp/tr1.out 2>&1 & H=$!
sleep 1; t0=$(date +%s); $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f $M >/dev/null 2>/tmp/tr1.err; rc=$?; t1=$(date +%s); mid=$(fp)
wait $H; hrc=$?
ok "T1 a table is busy: the apply gives up within seconds and leaves nothing" "$( [ $rc != 0 ] && grep -q 'lock timeout' /tmp/tr1.err && [ $((t1-t0)) -le 8 ] && [ "$mid" = "$before" ] && [ "$(q "select count(*) from pg_namespace where nspname = 'private'")" = 0 ] && echo yes)" "$((t1-t0)) s; $(grep -m1 ERROR /tmp/tr1.err)"
ok "T1 the open booking transaction commits undisturbed" "$( [ $hrc = 0 ] && ! grep -q ERROR /tmp/tr1.out && echo yes)" "rc $hrc"
stop=/tmp/tr.stop; rm -f $stop /tmp/tr2.*; for w in 1 2 3 4; do ( while [ ! -e $stop ]; do a=$(date +%s%N); q "begin; update bookings set guest_name = coalesce(guest_name, '') where id = '$row'; select count(*) from matches; select count(*) from notifications; commit" >/dev/null 2>>/tmp/tr2.err; echo $(( ($(date +%s%N)-a)/1000000 )) >> /tmp/tr2.ms; done ) & done
sleep 2; tries=0; done_=no; while [ $tries -lt 5 ]; do tries=$((tries+1)); if $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f $M >/dev/null 2>/tmp/tr2.apply; then done_=yes; break; fi; grep -m1 ERROR /tmp/tr2.apply; done
sleep 1; touch $stop; wait
ok "T2 under constant traffic the apply succeeds" "$( [ $done_ = yes ] && echo yes)" "$tries attempt(s)"
ok "T2 no player request failed meanwhile" "$( [ ! -s /tmp/tr2.err ] && echo yes)" "$(wc -l < /tmp/tr2.ms) requests, longest $(sort -n /tmp/tr2.ms | tail -1) ms, median $(sort -n /tmp/tr2.ms | awk '{a[NR]=$1} END {print a[int((NR+1)/2)]}') ms; $(grep -m1 ERROR /tmp/tr2.err)"
echo "apply under traffic: $pass passed, $fail failed"; [ $fail = 0 ]
