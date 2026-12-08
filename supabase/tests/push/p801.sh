#!/usr/bin/env bash
# P-801 completion (9 Dec): the two findings Aux's harness reported on #363 against 0135, and the cases the qualification
# campaign asks for. On a scratch copy of courtbook_test. LOCAL ONLY. Nothing is sent: claim_push_work is called to see
# what WOULD be sent, as the sender would, and nothing is reported back as delivered unless a check says so.
#   F-801-A  the hourly challenge limits could be reset with fresh installation ids (8 challenges an hour measured)
#   F-801-B  after a proven handover, the old owner's installation came back live on the same token with no proof
#   PSQL="sudo -u postgres psql" bash supabase/tests/push/p801.sh
#   CONTROL=oldlimits  the limits counted in push_token_challenges again (as 0135 before 9 Dec): F1 must FAIL
#   CONTROL=oldmove    a moved token keeps token_proven (as 0135 before 9 Dec): F2 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
T=courtbook_p801
cleanup() { $PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$T' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; }
cleanup
$PSQL -q -d postgres -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap cleanup EXIT
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\^|^PL/pgSQL|^SQL statement' | sed 's/^.*ERROR:  /ERR /'; }
as() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'; set request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\",\"session_id\":\"$2\"}'" -c "$3" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\^|^PL/pgSQL|^SQL statement' | sed 's/^.*ERROR:  /ERR /'; }
sender() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role push_sender" -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /'; }
status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }

case "${CONTROL:-}" in
  "") ;;
  oldlimits)
    # the limit check as 0135 had it before 9 Dec: counted in push_token_challenges (cascade-deleted with installations)
    q "select pg_get_functiondef('register_push_device(uuid,text,text,text,boolean,text)'::regprocedure)" \
      | python3 -c "import sys,re; s=sys.stdin.read(); i=s.index('      if (select count(*) from push_challenge_ledger'); j=s.index(\"        proof := 'limited';\", i)
s=s[:i]+\"      if (select count(*) from push_token_challenges c where c.token = p_token and c.created_at > now() - interval '1 hour') >= 3 or (select count(*) from push_token_challenges c where c.profile_id = me and c.created_at > now() - interval '1 hour') >= 5 then\n\"+s[j:]
print(s+';')" | $PSQL -q -d $T -v ON_ERROR_STOP=1 >/dev/null || { echo "control failed"; exit 2; }
    echo "CONTROL: limits counted in push_token_challenges (before 9 Dec)" ;;
  oldmove)
    for f in "register_push_device(uuid,text,text,text,boolean,text)" "confirm_push_token(uuid,text,text)"; do
      q "select pg_get_functiondef('$f'::regprocedure)" | sed "s/, token_proven = false   -- F-801-B//" | sed '/^  update push_devices set token_proven = false$/,/token_proven;$/d' \
        | (cat; echo ';') | $PSQL -q -d $T -v ON_ERROR_STOP=1 >/dev/null || { echo "control failed"; exit 2; }
    done
    echo "CONTROL: a moved token stays proven (before 9 Dec)" ;;
  *) echo "unknown CONTROL"; exit 2 ;;
esac

# accounts: A (the phone's first owner), C (the phone's new owner), B and E (hostile), D (C's phone switched account),
# and H1..H8 (eight hostile accounts for the per-token limit). Local sessions: auth.sessions is absent here, so every
# session id counts as live (push_session_exists); staging has real sessions and Aux's harness covers that.
U() { echo "f8010000-0000-4000-8000-$(printf %012d "$1")"; }
A=$(U 1); C=$(U 2); B=$(U 3); E=$(U 4); D=$(U 5)
q "insert into auth.users (id, phone) select ('f8010000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '+96176' || lpad(g::text, 6, '0') from generate_series(1, 40) g on conflict do nothing" >/dev/null
q "update profiles set name = 'P801 ' || right(id::text, 2), age_confirmed_at = now(), age_confirmed_via = 'app', rules_accepted_at = now() where id::text like 'f8010000-%'" >/dev/null
q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null   # delivery on in this copy only (owner)
q "delete from push_devices; delete from push_outbox; delete from push_token_challenges; delete from push_challenge_ledger" >/dev/null
SA=$(q "select gen_random_uuid()"); SC=$(q "select gen_random_uuid()"); SB=$(q "select gen_random_uuid()"); SE=$(q "select gen_random_uuid()"); SD=$(q "select gen_random_uuid()")
reg() { as "$1" "$2" "select register_push_device('$3', '$4', 'android', '0.8.0 (20)', ${5:-false}, ${6:-null})"; }   # profile session inst token [rotate] [secret]
secret() { echo "$1" | sed -n 's/.*"device_secret": "\([0-9a-f]*\)".*/\1/p'; }
proof() { echo "$1" | sed -n 's/.*"proof": "\([a-z]*\)".*/\1/p'; }
tok() { echo "ExponentPushToken[p801-$(q "select left(replace(gen_random_uuid()::text, '-', ''), 16)")]"; }
uuid() { q "select gen_random_uuid()"; }
# what the sender would send now, kept as "token|kind|installation-in-payload|nonce" lines; every claimed job is then
# marked accepted, as Expo's answer would be
CLAIMED=""
dispatch() {
  CLAIMED=$(sender "select token || '|' || coalesce(data->>'t', '') || '|' || coalesce(data->>'i', '') || '|' || coalesce(data->>'n', '') || '|' || coalesce(data->>'p', '') from claim_push_work(500)")
  local js; js=$(q "select coalesce(jsonb_agg(jsonb_build_object('job', id, 'ok', true, 'ticket', 'T' || id)), '[]') from push_outbox where status = 'pending' and claimed_until > now()")
  sender "select record_push_results('$js')" >/dev/null
}
challenges_to() { echo "$CLAIMED" | grep -F "$1|v|" | grep -c . ; }
nonce_for() { echo "$CLAIMED" | grep -F "$1|v|$2|" | cut -d'|' -f4 | head -1; }
live() { q "select coalesce(string_agg(case profile_id when '$A' then 'A' when '$C' then 'C' when '$B' then 'B' when '$D' then 'D' when '$E' then 'E' else 'other' end, ',' order by profile_id), '-') from push_devices where token = '$1' and disabled_at is null and token_proven"; }
notice() {   # a real notice of a pushable kind, queued for that installation
  local id; id=$(q "insert into notifications (profile_id, kind, body) values ('$2', 'booking_changed', 'x') returning id" | head -1)
  q "insert into push_outbox (installation, profile_id, kind, notice_id, rev) select '$1', '$2', 'n', id, rev from notifications where id = '$id'" >/dev/null; }

echo "== F-801-A: limits that a claimant's own identifiers cannot reset"
TA=$(tok); IA=$(uuid); reg $A $SA $IA "$TA" true >/dev/null
delivered=0; answers=""
for k in 1 2 3 4 5 6 7 8; do r=$(reg $E $SE "$(uuid)" "$TA" true); answers="$answers$(proof "$r") "; dispatch; delivered=$((delivered + $(challenges_to "$TA"))); done
expect "F1 (Aux P3b) one account, 8 claims of one token from 8 fresh installations in an hour: at most 3 challenges reach the phone, then 'limited'" \
  "$delivered|$(echo $answers | awk '{print $4}')" "3|limited"
expect "F1a the ledger still counts 3 although every challenge row went with the claimant's deleted installations (the old count would read 0)" \
  "$(q "select count(*) from push_challenge_ledger where token_hash = sha256(convert_to('$TA', 'UTF8'))")|$(q "select count(*) from push_token_challenges where token = '$TA'")" "3|0"
TB=$(tok); IAb=$(uuid); reg $A $SA $IAb "$TB" true >/dev/null
delivered=0
for k in $(seq 11 18); do r=$(reg "$(U $k)" "$(uuid)" "$(uuid)" "$TB" true); dispatch; delivered=$((delivered + $(challenges_to "$TB"))); done
expect "F1b eight DIFFERENT accounts claiming one token: the phone still gets at most 3 an hour (per token, whoever claims)" "$delivered" "3"
delivered=0
for k in 1 2 3 4 5 6 7; do TO=$(tok); reg "$(U $((20 + k)))" "$(uuid)" "$(uuid)" "$TO" true >/dev/null; r=$(reg $B $SB "$(uuid)" "$TO" true); dispatch; delivered=$((delivered + $(challenges_to "$TO"))); done
expect "F1c one account claiming 7 different people's tokens: at most 5 challenges an hour (per account)" "$delivered" "5"
q "delete from push_challenge_ledger where profile_id = '$B'" >/dev/null
IB=$(uuid); delivered=0
for k in 1 2 3 4 5; do TO=$(tok); reg "$(U $((30 + k)))" "$(uuid)" "$(uuid)" "$TO" true >/dev/null; r=$(reg $B $SB $IB "$TO" true); dispatch; delivered=$((delivered + $(challenges_to "$TO"))); done
expect "F1d one installation claiming 5 tokens in turn: at most 3 an hour (per installation)" "$delivered" "3"
TD=$(tok); reg "$(U 36)" "$(uuid)" "$(uuid)" "$TD" true >/dev/null
q "insert into push_challenge_ledger (token_hash, profile_id, installation, created_at) select sha256(convert_to('$TD', 'UTF8')), gen_random_uuid(), gen_random_uuid(), now() - interval '2 hours' - g * interval '1 minute' from generate_series(1, 10) g" >/dev/null
expect "F1e a token that already had 10 challenges today: 'limited' even in a new hour (10 a day per token)" "$(proof "$(reg "$(U 37)" "$(uuid)" "$(uuid)" "$TD" true)")" "limited"
q "insert into push_challenge_ledger (token_hash, profile_id, installation) select sha256(convert_to('x' || g, 'UTF8')), gen_random_uuid(), gen_random_uuid() from generate_series(1, 300) g" >/dev/null
TG=$(tok); reg "$(U 38)" "$(uuid)" "$(uuid)" "$TG" true >/dev/null
expect "F1f 300 challenges an hour across all accounts: every further claim is 'limited' (global)" "$(proof "$(reg "$(U 39)" "$(uuid)" "$(uuid)" "$TG" true)")" "limited"
q "delete from push_challenge_ledger" >/dev/null
q "update push_challenge_ledger set created_at = created_at" >/dev/null
TH=$(tok); reg $A $SA "$(uuid)" "$TH" true >/dev/null
for k in $(seq 11 22); do reg "$(U $k)" "$(uuid)" "$(uuid)" "$TH" true >/dev/null & done; wait
dispatch
expect "F1g twelve accounts claiming one token AT THE SAME TIME: still at most 3 challenges (checked and spent under the token's lock)" \
  "$(challenges_to "$TH")|$(q "select count(*) from push_challenge_ledger where token_hash = sha256(convert_to('$TH', 'UTF8'))")" "3|3"
expect "F1h the ledger is out of every client's reach" \
  "$(as $E $SE "select count(*) from push_challenge_ledger" | grep -c 'permission denied')" "1"
q "insert into push_challenge_ledger (token_hash, profile_id, installation, created_at) values (sha256(convert_to('old', 'UTF8')), gen_random_uuid(), gen_random_uuid(), now() - interval '3 days')" >/dev/null
q "select push_maintenance()" >/dev/null
expect "F1i maintenance prunes ledger entries older than 2 days and keeps the rest" \
  "$(q "select count(*) filter (where token_hash = sha256(convert_to('old', 'UTF8'))) || '/' || (count(*) > 0) from push_challenge_ledger")" "0/true"

echo "== F-801-B: a moved token is no longer proven; stale credentials cannot bring the old owner back"
q "delete from push_challenge_ledger" >/dev/null
handover() {   # $1 token: A proven on it, C claims and proves (C's phone answers its own challenge). Sets IA, IC, SECA, SECC
  IA=$(uuid); IC=$(uuid)
  SECA=$(secret "$(reg $A $SA $IA "$1" true)")
  notice $IA $A
  SECC=$(secret "$(reg $C $SC $IC "$1" true)")
  dispatch
  NC=$(nonce_for "$1" "$IC")
  P=$(as $C $SC "select confirm_push_token('$IC', '$SECC', '$NC')")
}
T1=$(tok); handover "$T1"
expect "F2 handover: C proves the token; A is paused, no longer proven, and its queued notice is dropped" \
  "$P|$(live "$T1")|$(q "select disabled_reason || '/' || token_proven from push_devices where installation = '$IA'")|$(q "select count(*) from push_outbox where installation = '$IA' and status = 'pending'")" \
  "proven|C|token_moved/false|0"
r=$(reg $A $SA $IA "$T1")
expect "F2a (Aux P4b) a heartbeat of A's installation with that token afterwards: A comes back only UNPROVEN ('proof: pending'); C alone is live" \
  "$(proof "$r")|$(live "$T1")" "pending|C"
notice $IA $A; notice $IC $C; dispatch
expect "F2b queued delivery: A's new notice is not sent anywhere ('unproven'); C's is sent to the phone; A's challenge names A's installation (C's app ignores it)" \
  "$(q "select skip_reason from push_outbox where installation = '$IA' and kind = 'n' order by id desc limit 1")|$(echo "$CLAIMED" | grep -F "$T1|n|" | grep -c "|$C$")|$(echo "$CLAIMED" | grep -F "$T1|v|$IA|" | grep -c .)" "unproven|1|1"
expect "F2c replay: C's spent nonce cannot prove A ('mismatch'); used again by C it is 'not_pending'; A has no nonce of its own" \
  "$(as $A $SA "select confirm_push_token('$IA', '$SECA', '$NC')")|$(as $C $SC "select confirm_push_token('$IC', '$SECC', '$NC')")|$(live "$T1")" "mismatch|not_pending|C"
SA2=$(uuid)
expect "F2d stale credentials: A signs in again (new session) and re-binds its installation with its OLD secret: still unproven, C alone live" \
  "$(proof "$(reg $A $SA2 $IA "$T1" false "'$SECA'")")|$(live "$T1")" "pending|C"
expect "F2e A rotates its installation secret (rotate=true): still unproven, C alone live" \
  "$(proof "$(reg $A $SA2 $IA "$T1" true)")|$(live "$T1")" "pending|C"
IA2=$(uuid)
expect "F2f A 'reinstalls' (a new installation id, same account, same token): unproven, C alone live" \
  "$(proof "$(reg $A $SA2 $IA2 "$T1" true)")|$(live "$T1")" "pending|C"
# account switching on C's phone: the same installation, now signed in as D (the take-over needs C's secret)
r=$(reg $D $SD $IC "$T1" true "'$SECC'")
expect "F2g account switch on C's phone (C → D on the same installation, with its secret): D is live at once, C's queue is gone, no other account is live" \
  "$(proof "$r")|$(live "$T1")|$(q "select count(*) from push_outbox where installation = '$IC' and profile_id = '$C' and status = 'pending'")" "|D|0"
IC2=$(uuid); SD2=$(uuid)
expect "F2h D reinstalls on that phone (a new installation id): live at once (its own previous installation is replaced), still alone" \
  "$(proof "$(reg $D $SD2 $IC2 "$T1" true)")|$(live "$T1")|$(q "select count(*) from push_devices where profile_id = '$D'")" "|D|1"
q "update push_devices set last_seen = now() - interval '31 days' where installation = '$IC2'" >/dev/null
expect "F2i the dead-holder rule is unchanged: once D's lease is over, a new claimant is bound at once (there is nobody left to protect)" \
  "$(proof "$(reg $E $SE "$(uuid)" "$T1" true)")|$(live "$T1")" "|E"

echo "== concurrency: proof, stale heartbeat, hostile claim and dispatch at once (20 rounds)"
bad_rounds=0; errors=0
for round in $(seq 1 20); do
  TX=$(tok); IA=$(uuid); IC=$(uuid); IB=$(uuid)
  SECA=$(secret "$(reg $A $SA $IA "$TX" true)"); SECC=$(secret "$(reg $C $SC $IC "$TX" true)")
  dispatch; NX=$(nonce_for "$TX" "$IC")
  out=$( (as $C $SC "select confirm_push_token('$IC', '$SECC', '$NX')" & reg $A $SA $IA "$TX" & reg $B $SB $IB "$TX" true & sender "select count(*) from claim_push_work(500)" & wait) 2>&1 )
  echo "$out" | grep -q "deadlock\|ERR " && errors=$((errors + 1))
  [ "$(live "$TX" | tr ',' '\n' | grep -c .)" -le 1 ] || bad_rounds=$((bad_rounds + 1))
  q "delete from push_challenge_ledger" >/dev/null
done
expect "F3 20 rounds of C's proof vs A's stale heartbeat vs B's hostile claim vs dispatch: never two live accounts on one token, no error or deadlock" \
  "$bad_rounds|$errors" "0|0"

echo; [ $status = 0 ] && echo "PASSED $n of $n" || echo "FAILED"
exit $status
