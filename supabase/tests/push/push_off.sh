#!/usr/bin/env bash
# PUSH-OFF isolation (9 Dec, qualification §2): with push disabled (the database's 'push_delivery' = 'off', 0135's
# default), nothing can be delivered, no silent challenge is issued, registration cannot be used to reach or pause
# anyone, no background step hands work out, and no role but the database owner can switch delivery on. Every check
# calls the database functions directly, as each role would through PostgREST, not through any screen.
# On a scratch copy of courtbook_test. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/push/push_off.sh
#   CONTROL=nogate  claim_push_work without the switch check: O2 must FAIL
#   CONTROL=regopen register_push_device without the A1 refusal (as #369): O4–O4g must FAIL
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
if [ "${CONTROL:-}" = regopen ]; then
  q "select pg_get_functiondef('register_push_device(uuid,text,text,text,boolean,text)'::regprocedure)" | sed "/if not push_delivery_on() then raise exception 'push_disabled'; end if;/d" | (cat; echo ';') | $PSQL -q -d $T -v ON_ERROR_STOP=1 >/dev/null
  echo "CONTROL: register_push_device without the A1 refusal"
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
# A device registered by an earlier build while delivery was on (the owner switches it on only to set this up)
q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
SECA=$(secret "$(reg $A $SA $IA "$TOK" true)")
IC=$(q "select gen_random_uuid()"); TOKC='ExponentPushToken[push-off-second-phone1]'
SECC=$(secret "$(reg $A $SA $IC "$TOKC" true)")
q "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null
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

echo "== registration is refused while off, and stores nothing (A1, 8 Dec; Aux PO-f)"
snap() { q "select count(*) || '/' || coalesce(string_agg(installation::text || ':' || profile_id::text || ':' || token || ':' || token_proven || ':' || coalesce(disabled_reason, '-'), ',' order by installation), '') from push_devices"; }
quiet() { q "select (select count(*) from push_token_challenges) || '|' || (select count(*) from push_outbox where kind = 'v') || '|' || (select count(*) from push_challenge_ledger)"; }
S0=$(snap)
IN=$(q "select gen_random_uuid()")
expect "O4 a new device (new installation, own token) is refused 'push_disabled'; nothing stored, no challenge, no silent push, no ledger entry" \
  "$(reg $A $SA $IN 'ExponentPushToken[push-off-brand-new-1]' true)|$(q "select count(*) from push_devices where installation = '$IN'")|$(quiet)" "ERR push_disabled|0|0|0|0"
expect "O4a a token refresh (the same installation, a new token, with its secret) is refused; the stored row is unchanged" \
  "$(reg $A $SA $IA 'ExponentPushToken[push-off-refreshed-1]' false "'$SECA'")|$(snap)" "ERR push_disabled|$S0"
expect "O4b a transfer (another account presents the owner's token) is refused; the owner is untouched, nothing of the claimant is stored" \
  "$(reg $B $SB $IB "$TOK" true)|$(q "select count(*) from push_devices where profile_id = '$B'")|$(snap)|$(quiet)" "ERR push_disabled|0|$S0|0|0|0"
expect "O4c another account on the owner's installation id is refused the same way (not even 'installation_bound' is learned)" \
  "$(reg $B $SB $IA "$TOK" true)|$(snap)" "ERR push_disabled|$S0"
expect "O4d a reused stale installation secret (rotation with the old secret, and a new session) is refused; nothing changes" \
  "$(reg $A $SA $IA "$TOK" true "'$SECA'")|$(reg $A "$(q "select gen_random_uuid()")" $IA "$TOK" false "'$SECA'")|$(snap)" "ERR push_disabled|ERR push_disabled|$S0"
expect "O4e challenge confirmation is refused 'push_disabled', with the right secret and with a guessed one" \
  "$(as $A $SA "select confirm_push_token('$IA', '$SECA', repeat('a', 64))")|$(as $B $SB "select confirm_push_token('$IB', repeat('c', 64), repeat('a', 64))")|$(snap)" "ERR push_disabled|ERR push_disabled|$S0"
expect "O4f older and unknown app versions are refused the same way (the build string changes nothing)" \
  "$(as $A $SA "select register_push_device('$IN', '$TOK', 'ios', '0.7.4 (12)')")|$(as $A $SA "select register_push_device('$IN', '$TOK', 'android', null)")|$(snap)" "ERR push_disabled|ERR push_disabled|$S0"
for k in 1 2 3 4 5 6 7 8 9 10; do reg $B $SB "$(q "select gen_random_uuid()")" "$TOK" true >/dev/null; done
expect "O4g ten more claims from fresh installations while off: nothing stored, no challenge, no silent push, no ledger entry" "$(snap)|$(quiet)" "$S0|0|0|0"
expect "O4h visitors cannot register at all" "$(role anon "select register_push_device('$IB', '$TOK', 'android', 'x')" | grep -c 'permission denied')" "1"
expect "O4i unregister stays available while off: without the secret 'stale' (nothing removed); with it, signed in, 'forgotten'" \
  "$(as $B $SB "select forget_push_device('$IC', repeat('b', 64))")|$(as $A $SA "select forget_push_device('$IC', '$SECC')")|$(q "select count(*) from push_devices where installation = '$IC'")" "stale|forgotten|0"
IE=$(q "select gen_random_uuid()")
q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
SECE=$(secret "$(reg $A $SA $IE 'ExponentPushToken[push-off-signed-out-1]' true)")
q "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null
expect "O4j a signed-out phone (anon) can still remove its own earlier registration with its secret" \
  "$(role anon "select forget_push_device('$IE', '$SECE')")|$(q "select count(*) from push_devices where installation = '$IE'")" "forgotten|0"
expect "O4k account preferences stay readable and settable while off (they hold no device or token)" \
  "$(as $A $SA "select messages from set_push_preferences(true, true, true)")" "t"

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
