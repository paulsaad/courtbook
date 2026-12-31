#!/usr/bin/env bash
# P8f (0156; Aux's finding on #510, 17 Dec): two other accounts X and Y claim ONE push token that account Z holds, and each
# answers its OWN valid challenge. Before 0156 the second proof succeeded on the row the first proof had just disabled,
# and disabled the first: both were told 'proven' and no row stayed live. On a scratch copy of courtbook_test. LOCAL ONLY;
# nothing is sent.
#   PSQL="sudo -u postgres psql" bash supabase/tests/push/p8f.sh
#   CONTROL=nop8f  confirm_push_token without 0156's line (as 0135): G1, G2 and G5 must FAIL
# Pass, every round: what each caller is told matches its row (a 'proven' caller is the live holder), and the token ends
# with exactly one live proven holder, which is the claimant that was told 'proven'.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
T=courtbook_p8f
cleanup() { $PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$T' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; }
cleanup
$PSQL -q -d postgres -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap cleanup EXIT
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\^|^PL/pgSQL|^SQL statement' | sed 's/^.*ERROR:  /ERR /'; }
as() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'; set request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\",\"session_id\":\"$2\"}'" -c "$3" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\^|^PL/pgSQL|^SQL statement' | sed 's/^.*ERROR:  /ERR /'; }
status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }

case "${CONTROL:-}" in
  "") ;;
  nop8f)
    q "select pg_get_functiondef('confirm_push_token(uuid,text,text)'::regprocedure)" \
      | python3 -c "import sys; s=sys.stdin.read(); line=\"  if d.disabled_at is not null then return 'not_pending'; end if;\n\"; assert line in s; print(s.replace(line, '')+';')" \
      | $PSQL -q -d $T -v ON_ERROR_STOP=1 >/dev/null || { echo "control failed"; exit 2; }
    echo "CONTROL: confirm_push_token proves a disabled row (0135, before 0156)" ;;
  *) echo "unknown CONTROL"; exit 2 ;;
esac

U() { echo "f8f00000-0000-4000-8000-$(printf %012d "$1")"; }
q "insert into auth.users (id, phone) select ('f8f00000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '+96177' || lpad(g::text, 6, '0') from generate_series(1, 80) g on conflict do nothing" >/dev/null
q "update profiles set name = 'P8F ' || right(id::text, 2), age_confirmed_at = now(), age_confirmed_via = 'app', rules_accepted_at = now() where id::text like 'f8f00000-%'" >/dev/null
q "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null   # delivery on in this copy only (owner)
q "delete from push_devices; delete from push_outbox; delete from push_token_challenges; delete from push_challenge_ledger" >/dev/null
secret() { sed -n 's/.*"device_secret": "\([0-9a-f]*\)".*/\1/p'; }
uuid() { q "select gen_random_uuid()"; }
reg() { as "$1" "$2" "select register_push_device('$3', '$4', 'android', '0.9.0 (4)', false, null)"; }   # profile session inst token
nonce() { q "select nonce from push_token_challenges where installation = '$1' and confirmed_at is null order by created_at desc limit 1"; }
livex() { q "select coalesce((token_proven and disabled_at is null)::text, 'none') from push_devices where installation = '$1'"; }

# one round: Z holds token TK (registered, unproven: no challenge reaches it here), then X and Y claim TK and answer their own
# challenges, one after the other (seq) or at the same time (par). Prints "X=<answer>/<live> Y=<answer>/<live> holders=<n>"
round() {
  local X=$(U $2) Y=$(U $3) Z=$(U $(( $2 + 40 )))
  local SX SY SZ IX IY IZ TK kx ky nx ny rx ry
  SX=$(uuid); SY=$(uuid); SZ=$(uuid); IX=$(uuid); IY=$(uuid); IZ=$(uuid)
  TK="ExponentPushToken[p8f-$(q "select left(md5(random()::text), 16)")]"
  reg $Z $SZ $IZ "$TK" >/dev/null
  kx=$(reg $X $SX $IX "$TK" | secret); ky=$(reg $Y $SY $IY "$TK" | secret)
  nx=$(nonce $IX); ny=$(nonce $IY)
  if [ -z "$kx" ] || [ -z "$ky" ] || [ -z "$nx" ] || [ -z "$ny" ]; then echo "setup-failed"; return; fi
  if [ "$1" = seq ]; then
    rx=$(as $X $SX "select confirm_push_token('$IX', '$kx', '$nx')"); ry=$(as $Y $SY "select confirm_push_token('$IY', '$ky', '$ny')")
  else
    local fx fy; fx=$(mktemp); fy=$(mktemp)
    as $X $SX "select confirm_push_token('$IX', '$kx', '$nx')" > "$fx" & as $Y $SY "select confirm_push_token('$IY', '$ky', '$ny')" > "$fy" & wait
    rx=$(cat "$fx"); ry=$(cat "$fy"); rm -f "$fx" "$fy"
  fi
  echo "X=$rx/$(livex $IX) Y=$ry/$(livex $IY) holders=$(q "select count(*) from push_devices where token = '$TK' and token_proven and disabled_at is null")"
}
# a round passes when exactly one caller is 'proven', it is the one live holder, and the other was told 'not_pending'
good() { case "$1" in "X=proven/true Y=not_pending/false holders=1"|"X=not_pending/false Y=proven/true holders=1") return 0;; *) return 1;; esac; }

echo "== P8f: two claimants of one token, each answering its own challenge"
r=$(round seq 1 2)
good "$r" && ok "G1 one after the other: the first valid proof wins, the second is told not_pending; one live holder ($r)" \
          || bad "G1 one after the other: exactly one proven and live holder, the other told not_pending" "$r"
pf=0; pr=""
for k in $(seq 3 12); do r=$(round par $k $((k + 20))); good "$r" || { pf=$((pf + 1)); pr="$pr [$r]"; }; done
[ $pf = 0 ] && ok "G2 at the same time, 10 rounds: every round has exactly one proven and live holder, told so" \
            || bad "G2 at the same time: $pf of 10 rounds wrong" "$pr"

echo "== controls that must still hold"
X=$(U 70); Z=$(U 71); SX=$(uuid); SZ=$(uuid); IX=$(uuid); IZ=$(uuid); TK="ExponentPushToken[p8f-single]"
reg $Z $SZ $IZ "$TK" >/dev/null
q "update push_devices set token_proven = true where installation = '$IZ'" >/dev/null   # Z is the proven live holder
kx=$(reg $X $SX $IX "$TK" | secret); nx=$(nonce $IX)
rx=$(as $X $SX "select confirm_push_token('$IX', '$kx', '$nx')")
[ "$rx|$(livex $IX)|$(livex $IZ)" = "proven|true|false" ] && ok "G3 a single claimant: proven and live; the old holder is paused (0135's handover unchanged)" \
  || bad "G3 a single claimant" "$rx|$(livex $IX)|$(livex $IZ)"
# the claimant told not_pending registers again (its next heartbeat): its row is re-enabled unproven, its pending challenge
# still stands, and answering it now proves it: the token moves back to it (the last valid proof wins, never both)
X=$(U 72); Y=$(U 73); Z=$(U 75); SX=$(uuid); SY=$(uuid); SZ=$(uuid); IX=$(uuid); IY=$(uuid); IZ=$(uuid); TK="ExponentPushToken[p8f-again]"
reg $Z $SZ $IZ "$TK" >/dev/null
kx=$(reg $X $SX $IX "$TK" | secret); ky=$(reg $Y $SY $IY "$TK" | secret); nx=$(nonce $IX); ny=$(nonce $IY)
as $X $SX "select confirm_push_token('$IX', '$kx', '$nx')" >/dev/null; ry=$(as $Y $SY "select confirm_push_token('$IY', '$ky', '$ny')")
reg $Y $SY $IY "$TK" >/dev/null; ny2=$(nonce $IY)
ry2=$(as $Y $SY "select confirm_push_token('$IY', '$ky', '${ny2:-$ny}')")
[ "$ry|$ry2|$(livex $IY)|$(livex $IX)" = "not_pending|proven|true|false" ] && ok "G4 the claimant told not_pending registers again and answers: it becomes the one live holder, the other is paused" \
  || bad "G4 the later claimant can prove after its next registration" "$ry|$ry2|$(livex $IY)|$(livex $IX)"
# a claim paused for another reason (a receipt said the device is gone) is not proven by its pending challenge
X=$(U 74); Z=$(U 76); SX=$(uuid); SZ=$(uuid); IX=$(uuid); IZ=$(uuid); TK="ExponentPushToken[p8f-paused]"
reg $Z $SZ $IZ "$TK" >/dev/null
kx=$(reg $X $SX $IX "$TK" | secret); nx=$(nonce $IX)
q "update push_devices set disabled_at = now(), disabled_reason = 'device_not_registered' where installation = '$IX'" >/dev/null
rx=$(as $X $SX "select confirm_push_token('$IX', '$kx', '$nx')")
[ "$rx|$(q "select token_proven from push_devices where installation = '$IX'")|$(livex $IZ)" = "not_pending|f|true" ] && ok "G5 a paused claim is not proven by its pending challenge (not_pending); the holder stays live" \
  || bad "G5 a paused claim" "$rx|$(q "select token_proven from push_devices where installation = '$IX'")|$(livex $IZ)"

echo "summary: $n checks, $status"
[ $status = 0 ] && echo "P8F: PASS" || echo "P8F: FAIL"
exit $status
