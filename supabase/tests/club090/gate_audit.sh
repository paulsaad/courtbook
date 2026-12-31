#!/usr/bin/env bash
# WS27 (11 Dec): after every 0.9.0 draft is applied, no function or policy may still carry the pre-0.9.0 staff gate
# (is_staff_of), and every function 0140 rank-gates must carry a rank gate. A later migration that redefines one of them
# from an older body (as run.sh's re-application once did, see 106h) would silently drop the club's roles: this catches it.
# Scratch copy of club090. LOCAL ONLY.
# (11 Dec) the set-up gates of 0153 (club_setup_can, require_club_setup: club_can, or onboarding assistance) and the
# members-only money read (club_member_rank_at_least) count as rank gates.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/gate_audit.sh
#   CONTROL=reapply: re-applies 0105 (the 0.8.0 payments_summary/payments_list/refunds_due/club_balances) → G1 and G2 fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_gates
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
if [ "${CONTROL:-}" = reapply ]; then mutate_note "reapply: 0105 applied again" $PSQL -X -q -d $T -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0105_fee_online_payments.sql; fi
mutation_required
GATED=$(python3 - <<'PYEND'
import re
import json, hashlib   # WS12: draft 0140 is numbered 0136 (backend-manifest-090.json; bytes checked)
r=[f for f in json.load(open('docs/club/090/backend-manifest-090.json'))['files'] if f['draft'].endswith('0140_club_roles.sql')][0]
assert hashlib.sha256(open(r['migration'],'rb').read()).hexdigest()==r['sha256']
s=open(r['migration']).read()
m=re.search(r'insert into rank_map values(.*?);\n',s,re.S)
print(' '.join(sorted(set(re.findall(r"\('([a-z_]+)', (\d)",m.group(1)) and [a for a,_ in re.findall(r"\('([a-z_]+)', (\d)",m.group(1))]))))
PYEND
)
chk "G0 the rank map lists the functions 0140 gates" "$( [ "$(echo $GATED | wc -w)" -ge 30 ] && echo yes)" "yes"
chk "G1 no function still uses the pre-0.9.0 staff gate (is_staff_of)" \
  "$(q "select coalesce(string_agg(proname, ' ' order by proname), 'none') from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ 'is_staff_of\(' and proname <> 'is_staff_of'")" "none"
chk "G1b no policy uses it either" "$(q "select count(*) from pg_policies where coalesce(qual, '') ~ 'is_staff_of\(' or coalesce(with_check, '') ~ 'is_staff_of\('")" "0"
missing=""
for fn in $GATED; do
  r=$(q "select bool_or(prosrc ~ '(club_rank_at_least|club_can|require_club_rank|club_member_can|require_club_member_rank|club_member_rank_at_least|club_setup_can|require_club_setup)\(') from pg_proc where pronamespace = 'public'::regnamespace and proname = '$fn'")
  [ "$r" = t ] || missing="$missing $fn($r)"
done
chk "G2 every function 0140 gates carries a rank gate ($(echo $GATED | wc -w) functions)" "${missing:-none}" "none"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "GATE AUDIT: PASS${CONTROL:+ (CONTROL=$CONTROL)}" || { echo "GATE AUDIT: FAIL${CONTROL:+ (CONTROL=$CONTROL)}"; exit 1; }
