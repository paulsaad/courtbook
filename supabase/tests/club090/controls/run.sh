#!/usr/bin/env bash
# Every planted-defect control of the club090 suites, at this tree (review of #441 at 84c9c0d6). A control counts as
# CAUGHT only when (1) the suite printed "MUTATION APPLIED" (lib/mutate.sh proved the defect is in place) and (2) the
# named checks FAILED. "NOT APPLIED" (exit 3) and "NOT CAUGHT" are both failures of this runner. '*' = any failing check.
#   PSQL="sudo -u postgres psql" OUT=/tmp/club090-controls bash supabase/tests/club090/controls/run.sh [suite ...]
# Needs club090 built with 0144 (DRAFT_0144=1 build.sh). LOCAL ONLY.
set -u
cd "$(dirname "$0")/../../../.."
export PSQL=${PSQL:-psql} PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules}
O=${OUT:-/tmp/club090-controls}; mkdir -p "$O"; : > "$O/summary.txt"
only=" ${*:-} "; bad=0
run() {  # suite control check-ids...   (env for the suite: E="VAR=value ...")
  local suite=$1 ctl=$2; shift 2
  [ "$only" = "  " ] || [[ "$only" == *" $suite "* ]] || return 0
  local log="$O/${suite}_${ctl}.log" rc
  env ${E:-} CONTROL=$ctl timeout 3600 bash supabase/tests/club090/$suite.sh > "$log" 2>&1; rc=$?
  local applied; applied=$(grep -c '^MUTATION APPLIED' "$log")
  local nf; nf=$(grep -cE '^FAIL' "$log")
  local missed=""
  for c in "$@"; do
    if [ "$c" = '*' ]; then { [ "$nf" -gt 0 ] || [ "$rc" != 0 ]; } || missed="$missed (any)"
    else grep -qE "^FAIL +$c[ :]" "$log" || missed="$missed $c"; fi
  done
  local verdict
  if [ "$rc" = 3 ] || [ "$applied" = 0 ]; then verdict="NOT APPLIED ($(grep -m1 'MUTATION NOT APPLIED' "$log" | cut -c1-120))"; bad=$((bad+1))
  elif [ -n "$missed" ]; then verdict="NOT CAUGHT:$missed"; bad=$((bad+1))
  else verdict="CAUGHT"; fi
  printf '%-22s %-12s | %s | applied %s | %s failing checks; wanted %s\n' "$suite" "$ctl" "$verdict" "$applied" "$nf" "$*" | tee -a "$O/summary.txt"
}
run privacy noflag F1 F2 F3 F4 G2 G4 G5 G6 G8 I1 I2 I3 I4 I5 I6 I8 L2 X1
run privacy wide L2
run privacy byname G8 I1 I8 I10
run privacy_races nolock W1a W1b W2a W2b W3a W3b
run matrix_races nolock X1 X2b X4a
run reconcile swap R1 R2 R8
run reconcile waive R3 R5 R7
run dfx090 nogate R5
run dfx090 nopolicy R6 R8
run migration_interrupt commit M146a
run decisions noguard E3a E3b
run decisions nodrawerlock D1r1
run decisions replayfirst E3h E3i E3j
run customers_equivalence rawkey E1 E2
run db_enforcement nogate '*'
run db_enforcement openrls '*'
run backup_restore nodata R4 B1
run backup_restore notrigger R1 B3
run booking_notes nopurge N12
run booking_notes noremoved N13 N15
run contention noexcl '*'
run contention nodedupe C4
run contention noadvisory C4
run customers rawdigits C1 C2 C3 C4 C5
run customers substring C0 C23
run desk silent H5
run desk partial S2
run desk arrived C2
run desk rawrebook C7
run desk_history leak H2
run finance_report before '*'
run first_owner oldassign A5 A9
run first_owner nolock '*'
run gate_audit reapply G1 G2
run revocation_api prefix A4 B1
run revocation_api md5key A2 A2b B2
run revocation_api recentphone A8
run revocation_api deskraw A9
run revocation_api bypass X1 X2
run revocation_api nobar S2 C1
run coach_visibility listed S2 S3 D1 K3
run coach_visibility policy H2 H3 U1 U3
run coach_visibility guard K4 K5 K7 K8
run coach_visibility myclubs M2 M5
run retired_clubs gate F4 G1 G2
run retired_clubs picker S1
run retired_clubs readable C1
run late_arrival rawrebook L11b
run money_examples nowaiver S1e
run money_races before R1a
run money_visibility overview '*'
run money_visibility ledger '*'
run onboarding noapproval N7b N8
run setup_races nolock R2
run setup_races nolock2 R3 R4
run setup_races forupdate R9
run setup_stress nolock '*'   # its report is JSON ("I3 round …"), then SETUP STRESS: FAIL
run stress prelock S1
E="DURATION=60" run sustained money invariants
run test nogate '*'
run test blockfree '*'
run test cancelcount '*'
run closure_permissions_ws7 recdelete C2 C11
run closure_permissions_ws7 anyone C5 C6
run closure_permissions_ws7 series1 C8 C10
for c in generic selfowner guard od3 exempt demo; do
  case $c in generic) ids=S9;; selfowner) ids=P1;; guard) ids=D3;; od3) ids=F1;; exempt) ids="X1 X2";; demo) ids="X3 X4";; esac
  run setup_boundaries $c $ids
done
# the clock control: its count is the check (20 of 60 instants fail: just after Beirut midnight and the DST nights)
if [ "$only" = "  " ] || [[ "$only" == *" money_window_time "* ]]; then
  CONTROL=utc timeout 3600 bash supabase/tests/club090/money_window_time.sh > "$O/money_window_time_utc.log" 2>&1
  nf=$(grep -cE '^FAIL' "$O/money_window_time_utc.log"); ap=$(grep -c '^MUTATION APPLIED' "$O/money_window_time_utc.log")
  v=$([ "$ap" -gt 0 ] && [ "$nf" = 20 ] && echo CAUGHT || echo "NOT CAUGHT/APPLIED")
  [ "$v" = CAUGHT ] || bad=$((bad+1))
  printf '%-22s %-12s | %s | applied %s | %s of 60 fail (expected 20)\n' money_window_time utc "$v" "$ap" "$nf" | tee -a "$O/summary.txt"
fi
# conservation's mutations (MUTATION=…; every run must FAIL)
for m in seen cutoff drawer; do
  [ "$only" = "  " ] || [[ "$only" == *" conservation "* ]] || continue
  MUTATION=$m SEEDS="${SEEDS:-1 2}" timeout 3600 bash supabase/tests/club090/conservation.sh > "$O/conservation_$m.log" 2>&1; rc=$?
  ap=$(grep -c '^MUTATION APPLIED' "$O/conservation_$m.log"); p=$(grep -c '^PASS ' "$O/conservation_$m.log"); f=$(grep -c '^FAIL ' "$O/conservation_$m.log")
  v=$([ "$rc" != 3 ] && [ "$ap" -gt 0 ] && [ "$p" = 0 ] && [ "$f" -gt 0 ] && echo CAUGHT || echo "NOT CAUGHT/APPLIED")
  [ "$v" = CAUGHT ] || bad=$((bad+1))
  printf '%-22s %-12s | %s | applied %s | runs: %s PASS, %s FAIL\n' conservation "$m" "$v" "$ap" "$p" "$f" | tee -a "$O/summary.txt"
done
echo; echo "controls not caught or not applied: $bad"
[ $bad = 0 ] && echo "CLUB090 CONTROLS: PASS" || { echo "CLUB090 CONTROLS: FAIL"; exit 1; }
