#!/usr/bin/env bash
# 0.9.0 financial safety qualification: ledger conservation (conservation.sql) over many seeds and both cash-refund
# rules (RM11), each run on its own scratch copy of club090. LOCAL ONLY (refuses any database name but club090*).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/conservation.sh            (20 seeds x 2 rules, 600 ops)
#   SEEDS="7 424242" OPS=300 bash supabase/tests/club090/conservation.sh
# Mutation controls (each must FAIL; the drafts are changed only in the scratch copy):
#   MUTATION=seen     the payment ignores what the screen showed (the 4-argument behaviour)  → C8, every run (part D2)
#   MUTATION=cutoff   a cancellation's debt recomputed from the club's current cut-off (before S2b) → C10, every run (part D)
#   MUTATION=drawer   a drawer's expected total ignores cash refunds taken from it → C4, every 'drawer' run (part D3)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090; T=club090_cons
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
SEEDS=${SEEDS:-"1 2 3 4 5 6 7 8 9 10 11 12 13 99 2024 31337 90001 123456 424242 999983"}
OPS=${OPS:-600}
CONTROL=${CONTROL:-${MUTATION:-}}   # the planted defect of this suite is named MUTATION; the helper reports it as CONTROL
# the drawer mutation is visible only when refunds go through drawers: its control runs that rule alone, so every run must FAIL
if [ "${MUTATION:-}" = drawer ]; then MODES=${MODES:-drawer}; else MODES=${MODES:-"outside_drawers drawer"}; fi
$PSQL -X -At -d $SRC -c "select 1" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
mutate() {
  case "${MUTATION:-}" in
    "") ;;
    seen) d() { $PSQL -X -At -d $T -c "select pg_get_functiondef('record_reception_payment(uuid,bigint,text,uuid,bigint,int)'::regprocedure)"; }
          o=$(d); mutate_text $T seen-1 "$o" "$(printf '%s\n' "$o" | sed -e "s/raise exception 'seen_required'/null/")"
          o=$(d); mutate_text $T seen-2 "$o" "$(printf '%s\n' "$o" | sed -e "s/raise exception 'payment_changed_elsewhere'/null/")" ;;
    cutoff) o=$($PSQL -X -At -d $T -c "select pg_get_functiondef('booking_money(uuid)'::regprocedure)")
            mutate_text $T cutoff "$o" "$(printf '%s\n' "$o" | sed "s/then coalesce(b.cancel_owes, false)/then b.cancelled_cause = 'player' and b.cancelled_at >= b.start_at - make_interval(hours => (select cancel_cutoff_hours from clubs c where c.id = b.club_id))/")" ;;
    drawer) o=$($PSQL -X -At -d $T -c "select pg_get_functiondef('close_cash_session(uuid,bigint,text)'::regprocedure)")
            mutate_text $T drawer "$o" "$(printf '%s\n' "$o" | sed "s/kind in ('payment', 'void', 'refund')/kind in ('payment', 'void')/")" ;;
    *) echo "unknown MUTATION ${MUTATION}"; exit 2 ;;
  esac
}
pass=0; fail=0
for mode in $MODES; do
  for seed in $SEEDS; do
    $PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
    mutate || exit 2
    out=$($PSQL -X -q -At -d $T -v seed="$seed" -v ops="$OPS" -v refund_source="$mode" -f supabase/tests/club090/conservation.sql 2>&1 | grep -v '^$')
    if echo "$out" | tail -1 | grep -q "CONSERVATION: PASS"; then pass=$((pass+1)); echo "PASS  $(echo "$out" | head -1)"
    else fail=$((fail+1)); echo "FAIL  seed $seed, refunds $mode"; echo "$out" | sed 's/^/      | /' | tail -12; fi
  done
done
mutation_required
echo
echo "CONSERVATION ${MUTATION:+(MUTATION=$MUTATION) }runs: $pass PASS, $fail FAIL (OPS=$OPS)"
[ "$fail" = 0 ]
