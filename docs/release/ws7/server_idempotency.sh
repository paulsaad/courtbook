#!/usr/bin/env bash
# WS7 (13 Dec, Main): the server side of a lost response, independent of the app. Scratch copy of club090. LOCAL ONLY.
set -u
PSQL=${PSQL:-"sudo -u postgres psql"}; T=club090_ws7
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template club090" >/dev/null 2>&1 || { echo "needs club090"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role ${3:-authenticated}; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
n=0; f=0; chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; f=$((f+1)); fi; }
P=c9000000-0000-4000-8000-00000000a006; O=c9000000-0000-4000-8000-0000000b0003; CED=c9000000-0000-4000-8000-0000000c0001
q "update clubs set payment_mode = 'at_desk' where id = '$CED'" >/dev/null
q "select set_config('request.jwt.claim.sub', '$P', false), confirm_age(true, 'web')" >/dev/null
K=$(q "select id from courts where club_id = '$CED' and active order by sort limit 1")
for d in 10 11 12 13; do for h in 10 11 12 13 14 15 16; do
  S=$(q "select (((now() at time zone 'Asia/Beirut')::date + $d) + make_time($h,0,0)) at time zone 'Asia/Beirut'"); E=$(q "select '$S'::timestamptz + interval '60 minutes'")
  free=$(q "select not exists (select 1 from bookings where court_id = '$K' and status in ('confirmed','held') and tstzrange(start_at, end_at) && tstzrange('$S', '$E'))")
  QU=$(as $P "select booking_quote('$K', '$S', '$E')")
  [ "$free" = t ] && [ "${QU#ERR}" = "$QU" ] && break 2
done; done
TOK=$(q "select gen_random_uuid()")
B0=$(q "select count(*) from bookings")
R1=$(as $P "select reserve_quoted('$K', '$S', '$E', '$TOK', '$QU'::jsonb)")
R2=$(as $P "select reserve_quoted('$K', '$S', '$E', '$TOK', '$QU'::jsonb)")   # the app retries after a lost answer
chk "I1 first reservation books" "$(echo "$R1" | grep -c booking)" "1"
chk "I2 the retry with the same token returns the same booking, marked replayed" "$(python3 -c "import json,sys;a=json.loads(sys.argv[1]);b=json.loads(sys.argv[2]);print(a.get('booking_id')==b.get('booking_id'), b.get('replayed'))" "$R1" "$R2")" "True True"
chk "I3 exactly one booking row was created" "$(q "select count(*) from bookings") " "$((B0+1)) "
chk "I4 the token lookup finds it for its owner" "$(as $P "select status from my_booking_by_token('$TOK')")" "confirmed"
chk "I5 another player's token lookup sees nothing" "$(as $O "select count(*) from my_booking_by_token('$TOK')")" "0"
R3=$(as $O "select reserve_quoted('$K', '$S', '$E', '$TOK', '$QU'::jsonb)")
B1=$(python3 -c "import json,sys;print(json.loads(sys.argv[1])['booking_id'])" "$R1")
chk "I6 another player reusing the token gets no booking and changes nothing (refused; one row, still the first player's)" "$(echo "$R3" | grep -c '"booking_id"')|$(q "select count(*) from bookings")|$(q "select player_id from bookings where id = '$B1'")" "0|$((B0+1))|$P"
chk "I7 anonymous cannot reserve" "$($PSQL -X -q -At -d $T -c "set role anon;" -c "select reserve_quoted('$K', '$S', '$E', gen_random_uuid(), '$QU'::jsonb)" 2>&1 | grep -c 'permission denied\|ERROR')" "1"
BID=$(python3 -c "import json,sys;print(json.loads(sys.argv[1])['booking_id'])" "$R1")
L0=$(q "select count(*) from club_ledger")
as $P "select cancel_booking('$BID', false)" >/dev/null
C2=$(as $P "select cancel_booking('$BID', false)")   # the app retries a cancellation after a lost answer
chk "I8 cancellation retry: still cancelled once, no second effect" "$(q "select status from bookings where id = '$BID'")|$(q "select count(*) from club_ledger")" "cancelled|$L0"
chk "I9 the retry answers without changing anything (error or no-op, never a second cancellation)" "$(q "select count(*) from bookings where id = '$BID' and status = 'cancelled'")" "1"
echo "C2 answer: ${C2:-<none>}"
echo "server_idempotency: $((n-f)) of $n"; [ $f = 0 ] && echo "WS7 SERVER IDEMPOTENCY: PASS" || { echo "WS7 SERVER IDEMPOTENCY: FAIL"; exit 1; }
