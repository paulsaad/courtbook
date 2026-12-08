#!/usr/bin/env bash
# PUSH-OFF isolation (9 Dec, qualification §2): with push disabled (the database's 'push_delivery' = 'off', 0135's
# default), nothing can be delivered, no silent challenge is issued, registration cannot be used to reach or pause
# anyone, no background step hands work out, and no role but the database owner can switch delivery on. Every check
# calls the database functions directly, as each role would through PostgREST, not through any screen.
# On a scratch copy of courtbook_test. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/push/push_off.sh
#   CONTROL=nogate  claim_push_work without the switch check: O2 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
T=courtbook_push_off
cleanup() { $PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$T' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; }
cleanup
$PSQL -q -d postgres -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap cleanup EXIT
filt() { grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\^|^PL/pgSQL|^SQL statement' | sed 's/^.*ERROR:  /ERR /'; }
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1 | filt; }
as() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'; set request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\",\"session_id\":\"$2\"}'" -c "$3" 2>&1 | filt; }
role() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role $1; set request.jwt.claim.sub = ''" -c "$2" 2>&1 | filt; }
status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }

if [ "${CONTROL:-}" = nogate ]; then
  q "select pg_get_functiondef('claim_push_work(integer)'::regprocedure)" | sed '/if not push_delivery_on() then return; end if;/d' | (cat; echo ';') | $PSQL -q -d $T -v ON_ERROR_STOP=1 >/dev/null
  echo "CONTROL: claim_push_work without the switch"
fi

U() { echo "0ff00000-0000-4000-8000-$(printf %012d "$1")"; }
A=$(U 1); B=$(U 2)
q "insert into auth.users (id, phone) select ('0ff00000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '+96175' || lpad(g::text, 6, '0') from generate_series(1, 3) g on conflict do nothing" >/dev/null
q "update profiles set name = 'Off ' || right(id::text, 1), age_confirmed_at = now(), age_confirmed_via = 'app', rules_accepted_at = now() where id::text like '0ff00000-%'" >/dev/null
q "delete from push_devices; delete from push_outbox; delete from push_token_challenges; delete from push_challenge_ledger" >/dev/null
SA=$(q "select gen_random_uuid()"); SB=$(q "select gen_random_uuid()")
IA=$(q "select gen_random_uuid()"); IB=$(q "select gen_random_uuid()")
TOK='ExponentPushToken[push-off-owner-token1]'
reg() { as "$1" "$2" "select register_push_device('$3', '$4', 'android', '0.8.0 (20)', ${5:-false}, ${6:-null})"; }
secret() { echo "$1" | sed -n 's/.*"device_secret": "\([0-9a-f]*\)".*/\1/p'; }

echo "== the switch"
expect "O1 after the migrations, delivery is OFF" "$(q "select value from app_settings where key = 'push_delivery'")|$(q "select push_delivery_on()")" "off|f"
for r in authenticated service_role push_sender; do
  expect "O1-$r cannot switch delivery on, insert the key again or delete it (owner only)" \
    "$(role $r "update app_settings set value = 'on' where key = 'push_delivery'" | grep -c 'push_delivery_owner_only\|permission denied')|$(role $r "delete from app_settings where key = 'push_delivery'" | grep -c 'push_delivery_owner_only\|permission denied')|$(q "select value from app_settings where key = 'push_delivery'")" "1|1|off"
done
expect "O1b anon cannot touch it either" "$(role anon "update app_settings set value = 'on' where key = 'push_delivery'" | grep -c 'permission denied')" "1"
expect "O1c even the owner can only set 'on' or 'off'" "$(q "update app_settings set value = 'maybe' where key = 'push_delivery'")" "ERR push_delivery_value"
expect "O1d no role but the owner can call the switch's reader (clients, the service key, the sender)" "$(role authenticated "select push_delivery_on()" | grep -c "permission denied")|$(role anon "select push_delivery_on()" | grep -c "permission denied")|$(role service_role "select push_delivery_on()" | grep -c "permission denied")|$(role push_sender "select push_delivery_on()" | grep -c "permission denied")" "1|1|1|1"

echo "== nothing is delivered"
SECA=$(secret "$(reg $A $SA $IA "$TOK" true)")
NID=$(q "insert into notifications (profile_id, kind, body) values ('$A', 'booking_changed', 'x') returning id" | head -1)
q "insert into push_outbox (installation, profile_id, kind, notice_id, rev) select '$IA', '$A', 'n', id, rev from notifications where id = '$NID';
   insert into push_outbox (installation, profile_id, kind, g) values ('$IA', '$A', 'r', 1)" >/dev/null
expect "O2 the sender's role claims nothing while off, though jobs are due (an alert and a badge sync)" \
  "$(role push_sender "select count(*) from claim_push_work(500)")|$(q "select count(*) from push_outbox where status = 'pending' and claimed_until is null")" "0|2"
expect "O2b the website's service key (the sender route's own connection) claims nothing either" "$(role service_role "select count(*) from claim_push_work(500)")" "0"
for f in "claim_push_work(500)" "push_prepare(200)" "record_push_results('[]')" "push_receipts_due(100)" "record_push_receipts('[]')" "push_maintenance()"; do
  expect "O3 $f: refused to anon and to signed-in users (direct RPC)" \
    "$(role anon "select * from $f" | grep -c 'permission denied')|$(as $A $SA "select * from $f" | grep -c 'permission denied')" "1|1"
done
expect "O3b the outbox, devices, challenges and ledger are unreadable and unwritable by clients" \
  "$(as $A $SA "select count(*) from push_outbox" | grep -c 'permission denied')|$(as $A $SA "select count(*) from push_devices" | grep -c 'permission denied')|$(as $A $SA "select count(*) from push_token_challenges" | grep -c 'permission denied')|$(as $A $SA "select count(*) from push_challenge_ledger" | grep -c 'permission denied')|$(as $A $SA "insert into push_outbox (installation, profile_id, kind, g) values ('$IA', '$A', 'r', 2)" | grep -c 'permission denied')" "1|1|1|1|1"

echo "== no silent challenge, and registration reaches or pauses no one"
r=$(reg $B $SB $IB "$TOK" true); SECB=$(secret "$r")
expect "O4 another account presents the owner's token while off: told 'proof: pending'; NO challenge row, NO queued silent push, NO ledger entry" \
  "$(echo "$r" | grep -o '"proof": "[a-z]*"')|$(q "select count(*) from push_token_challenges")|$(q "select count(*) from push_outbox where kind = 'v'")|$(q "select count(*) from push_challenge_ledger")" '"proof": "pending"|0|0|0'
expect "O4b the owner is untouched (enabled, proven); the claimant is unproven and can prove nothing ('not_pending': there is no challenge to answer)" \
  "$(q "select coalesce(disabled_reason, 'enabled') || '/' || token_proven from push_devices where installation = '$IA'")|$(q "select token_proven from push_devices where installation = '$IB'")|$(as $B $SB "select confirm_push_token('$IB', '$SECB', repeat('a', 64))")" "enabled/true|f|not_pending"
expect "O4c the claimant cannot take the owner's installation (installation_bound) nor forget it without its secret (stale)" \
  "$(reg $B $SB $IA "$TOK" true)|$(as $B $SB "select forget_push_device('$IA', repeat('b', 64))")|$(q "select count(*) from push_devices where installation = '$IA' and profile_id = '$A'")" "ERR installation_bound|stale|1"
for k in 1 2 3 4 5 6 7 8 9 10; do reg $B $SB "$(q "select gen_random_uuid()")" "$TOK" true >/dev/null; done
expect "O4d ten more claims from fresh installations while off: still no challenge, no silent push, no ledger entry (nothing is spent while off)" \
  "$(q "select count(*) from push_token_challenges")|$(q "select count(*) from push_outbox where kind = 'v'")|$(q "select count(*) from push_challenge_ledger")" "0|0|0"
expect "O4e visitors cannot register at all" "$(role anon "select register_push_device('$IB', '$TOK', 'android', 'x')" | grep -c 'permission denied')" "1"

echo "== nothing stored while off goes out stale when delivery is switched on later"
q "update push_outbox set created_at = now() - interval '25 hours' where installation = '$IA'" >/dev/null
q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
sent=$(role push_sender "select coalesce(string_agg(coalesce(data->>'t', '?'), ','), '-') from claim_push_work(500)")
expect "O5 on switch-on (owner), alerts queued over a day ago are skipped as expired, not sent; no challenge exists until a claimant registers again" \
  "$(q "select skip_reason from push_outbox where installation = '$IA' and kind = 'n'")|$(echo "$sent" | tr ',' '\n' | grep -c '^v$')" "expired|0"
q "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null
expect "O5b switched off again (owner): the very next claim hands out nothing" "$(role push_sender "select count(*) from claim_push_work(500)")" "0"

echo; [ $status = 0 ] && echo "PASSED $n of $n" || echo "FAILED"
exit $status
