#!/usr/bin/env bash
# LIVE payment-schema expansion rehearsal (qualification 10 Dec, §5). On a scratch database built along the live path
# as live-db.yml allows it today (0001–0104, 0111, 0112: no payment migrations), with a live-like pilot (a real club
# paying at the desk, players, a booking), it rehearses the proposed sequence one migration at a time, each through its
# own read-only live preflight and postcheck (supabase/live/l080_*.sql, the workflow's runner), then 0115–0135, then
# proves: online payments stay off, the pilot keeps working (0.7.x door and the 0.8.0 path), the payment tables expose
# nothing, the legacy and push switches cannot be bypassed, and no worker can move money. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/live/live_expand.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_liveexp
URL="postgresql:///$DB?host=/var/run/postgresql"
cleanup() { $PSQL -q -X -d postgres -c "alter database $DB reset all" >/dev/null 2>&1; $PSQL -q -X -d postgres -c "drop database if exists $DB" >/dev/null 2>&1; }
$PSQL -q -X -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || exit 2
trap cleanup EXIT
q() { $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "$1" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\^|^PL/pgSQL|^SQL statement' | sed 's/^.*ERROR:  /ERR /'; }
as() { $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'; set request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}'" -c "$2" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\^|^PL/pgSQL|^SQL statement' | sed 's/^.*ERROR:  /ERR /'; }
role() { $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "set role $1" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /'; }
check() { sudo -u postgres bash .github/scripts/run-check.sh "$URL" "supabase/live/l080_$1_$2.sql" status >/tmp/lx_$$.txt 2>&1 && echo pass || echo stop; }
apply() { $PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$(ls supabase/migrations/$1_*.sql)" >/tmp/lx_apply_$$.txt 2>&1 && echo applied || echo "failed: $(grep -m1 ERROR /tmp/lx_apply_$$.txt)"; }
status=0; n=0
expect() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; [ -s /tmp/lx_$$.txt ] && grep STOP /tmp/lx_$$.txt | sed 's/^/     /' | head -5; status=1; fi; }

$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -c 'set client_min_messages to warning' -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  b=$(basename "$f"); num=${b:0:4}
  case $num in 0105|0106|0107|0108|0109|0110|0114) continue;; esac
  [[ "$num" > "0112" ]] && continue
  $PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "cannot build the live path: $b"; exit 2; }
done
# a live-like pilot: one real club paying at the desk, two players, one booking already made at the desk
PL=7e000000-0000-4000-8000-000000000001; P2=7e000000-0000-4000-8000-000000000002
q "insert into auth.users (id, phone) values ('$PL', '+96170900001'), ('$P2', '+96170900002')" >/dev/null
q "update profiles set name = 'Live ' || right(id::text, 1), age_confirmed_at = now(), age_confirmed_via = 'app', rules_accepted_at = now() where id in ('$PL', '$P2')" >/dev/null
CLUB=$(q "insert into clubs (name, slug, payment_mode, is_demo, active) values ('Pilot Club', 'pilot-club', 'at_desk', false, true) returning id" | head -1)
COURT=$(q "insert into courts (club_id, name, sport, sort) values ('$CLUB', 'Court 1', 'padel', 1) returning id" | head -1)
q "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$CLUB', null, 127, '00:00', '23:59', 20, 'all day')" >/dev/null
at() { echo "((current_date + $1)::timestamp + time '$2') at time zone 'Asia/Beirut'"; }
B0=$(as $PL "select (book_at_desk('$COURT', $(at 3 10:00), $(at 3 11:00), gen_random_uuid())).booking_id" | tail -1)
expect "L0 the live path (0001–0104, 0111, 0112) with a pilot club at the desk: a player books through the 0.7.x door" "$(q "select status from bookings where id = '$B0'")" "confirmed"

echo "== the payment schema, one migration at a time, each with its own live preflight and postcheck"
for s in 0105 0106 0107 0108 0109 0110 0114; do
  expect "$s preflight passes; applied as one transaction; postcheck passes; its preflight now STOPs (already applied)" \
    "$(check $s preflight)|$(apply $s)|$(check $s postcheck)|$(check $s preflight)" "pass|applied|pass|stop"
done
# controls: each preflight is not a formality
# the database itself refuses a real club on 'simulated' (clubs_simulated_only_demo) and, after 0133, on 'fee_online'
# while the door is open; the control lifts that constraint in this scratch copy only, to show the check would see it
q "alter table clubs drop constraint clubs_simulated_only_demo; update clubs set payment_mode = 'simulated' where id = '$CLUB'" >/dev/null
expect "X1 CONTROL: a real club not at the desk makes the group's checks STOP (online payments must stay off)" "$(check 0114 postcheck)" "stop"
q "update clubs set payment_mode = 'at_desk' where id = '$CLUB'" >/dev/null
q "alter table clubs add constraint clubs_simulated_only_demo check (payment_mode <> 'simulated' or is_demo)" >/dev/null
q "alter database $DB set app.payment_provider = 'whish'" >/dev/null
expect "X2 CONTROL: a real provider configured for the database makes them STOP" "$(check 0114 postcheck)" "stop"
q "alter database $DB reset app.payment_provider" >/dev/null
expect "X3 CONTROL: a step out of order is refused by its preflight (0110 before 0109's marker: here 0105's preflight on a database that already has 0105)" "$(check 0105 preflight)" "stop"

echo "== the rest of 0.8.0, in order"
blocked=""
for f in $(ls supabase/migrations/*.sql | sort); do
  b=$(basename "$f"); num=${b:0:4}
  [[ "$num" > "0114" ]] || continue
  r=$(apply "$num"); [ "$r" = applied ] || blocked="$blocked $num:$r"
done
expect "R1 every migration 0115–0135 applies after the payment group (nothing blocked, unlike today's live path)" "${blocked:-none}" "none"

echo "== afterwards: still no money, the pilot still works, nothing exposed, nothing bypassable"
expect "A1 online payments off: the pilot club is at the desk, the provider is the simulated one, no attempt, no charge" \
  "$(q "select payment_mode from clubs where id = '$CLUB'")|$(q "select coalesce(nullif(current_setting('app.payment_provider', true), ''), 'simulated')")|$(q "select count(*) from payment_attempts")|$(q "select count(*) from fee_charges")" "at_desk|simulated|0|0"
B1=$(as $P2 "select (book_at_desk('$COURT', $(at 4 10:00), $(at 4 11:00), gen_random_uuid())).booking_id" | tail -1)
QT=$(as $PL "select booking_quote('$COURT', $(at 5 10:00), $(at 5 11:00))" | tail -1)
R2=$(as $PL "select reserve_quoted('$COURT', $(at 5 10:00), $(at 5 11:00), gen_random_uuid(), '$QT'::jsonb)" | tail -1)
expect "A2 the pilot keeps working: the 0.7.x app books through the door (open until the switch); the 0.8.0 path books at the desk; neither creates a payment" \
  "$(q "select status from bookings where id = '$B1'")|$(q "select '$R2'::jsonb->>'result'")|$(q "select count(*) from payments where booking_id in ('$B0', '$B1', ('$R2'::jsonb->>'booking_id')::uuid)")" "confirmed|booked|0"
expect "A3 the earlier booking (made before the expansion) is untouched" "$(q "select status from bookings where id = '$B0'")" "confirmed"
DEMO=$(q "insert into clubs (name, slug, payment_mode, is_demo, active, service_fee_usd) values ('Demo', 'demo-x', 'simulated', true, true, 1) returning id" | head -1)
DC=$(q "insert into courts (club_id, name, sport, sort) values ('$DEMO', 'Demo 1', 'padel', 1) returning id" | head -1)
DB1=$(q "insert into bookings (club_id, court_id, player_id, created_by, start_at, end_at, status, source, price_usd)
         values ('$DEMO', '$DC', '$PL', '$PL', $(at 6 10:00), $(at 6 11:00), 'confirmed', 'app', 20) returning id" | head -1)
q "insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status)
   values ('$DB1', '$PL', '$DEMO', 'simulated', 20, 1, 21, 'pending')" | sed 's/^/     (payment row: /; s/$/)/'
mine=$(as $PL "select count(*) from payments"); theirs=$(as $P2 "select count(*) from payments")
expect "A4 payments are private: the owner sees their row, another player sees none, a visitor is refused; attempts, charges and reconciliation are closed to players" \
  "$mine|$theirs|$(role anon "select count(*) from payments" | grep -c 'permission denied')|$(as $P2 "select count(*) from fee_charges" | grep -c 'permission denied\|^0$')|$(as $P2 "select count(*) from payment_reconciliation" | grep -c 'permission denied\|^0$')" "1|0|1|1|1"
q "delete from payments where booking_id = '$DB1'" >/dev/null
expect "A5 a real club cannot be put on online payments while the legacy door is open, even by the owner (0133)" \
  "$(q "update clubs set payment_mode = 'fee_online' where id = '$CLUB'")" "ERR legacy_booking_open"
expect "A6 the legacy door and push delivery switches move only for the database owner (the service key and players are refused)" \
  "$(role service_role "update app_settings set value = 'refused' where key = 'legacy_booking'" | grep -c 'owner_only\|permission denied')|$(role service_role "update app_settings set value = 'on' where key = 'push_delivery'" | grep -c 'owner_only\|permission denied')|$(q "select string_agg(key || '=' || value, ',' order by key) from app_settings where key in ('legacy_booking', 'push_delivery')")" "1|1|legacy_booking=allowed,push_delivery=off"
expect "A7 no worker can move money: no schedule but the deletion retry; the payments sweep has no schedule and runs only with a configured provider" \
  "$(python3 -c "import json; print(','.join(sorted(json.load(open('vercel.json')).get('schedules', {}).keys())))")|$(grep -c 'paymentConfigProblem' src/app/api/internal/payments/sweep/route.ts | tr -d ' ' | sed 's/^[1-9][0-9]*$/gated/')" "deletion-retry|gated"
expect "A8 push stays off: delivery off, nothing claimable" "$(role push_sender "select count(*) from claim_push_work(500)")" "0"
rm -f /tmp/lx_$$.txt /tmp/lx_apply_$$.txt
echo; [ $status = 0 ] && echo "PASSED $n of $n" || echo "FAILED"
exit $status
