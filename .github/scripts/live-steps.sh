#!/usr/bin/env bash
# The live (production) database rollout steps, in their only allowed order. Single source for
# .github/workflows/live-db.yml and its tests. Prints, for one step:
#   migrations: <file> ...      (supabase/migrations, applied together in ONE transaction)
#   preflight: <check file> <run-check.sh mode>
#   postcheck: <check file> <run-check.sh mode>
#   requires:  <check file> <mode> | none   (the PREVIOUS step's postcheck: it must pass before this step is applied)
#   authorize: <phrase> | none              (0105–0112, 0114: the run's 'authorize' input must be exactly this phrase)
# Live keeps no record of applied migrations (staging has staging_meta.applied), so the order is proven from the
# schema itself: the previous step's postcheck passes (it is in place) and this step's preflight passes (this step is
# not). Some preflights alone do not pin the previous step (0100's checks only what 0100 itself changes).
# 0102 (chat notices without text) has no undo: its recovery is supabase/rollback/0102_recovery.sql, separately approved.
# 0104 (MatchSlot player texts) is text only; its undo is supabase/rollback/0104_down.sql.
# 0103 (table-privilege hardening) removes table rights only; its rollback supabase/rollback/0103_down.sql re-grants them
# exactly (separately approved). Its checks use the item|ok|detail format (run-check mode all).
# The retired payment numbers 0094–0098 are not steps and never will be (live-db.yml refuses a branch carrying one).
# Payments (M12) are 0105–0110, after 0104, and 0114, after 0112: one migration per step, each with its own live phrase
# 'apply <n> payments on live' and the same read-only checks as staging (supabase/live/m12_*: the preflight's part 1,
# which also proves real payments are off; the postcheck, all rows). They add the payment schema only: every club stays
# at the desk (or simulated, demo clubs only) and no real provider is configured. Recovery is forward only: the objects
# stay dormant while no club takes fees online; an undo (supabase/rollback/<n>_down.sql where one exists; 0109 has none)
# needs its own approval and is never run here. Docs: docs/m12/LIVE-STEPS.md.
# 0111 (photo pre-approval) and 0112 (Apple token storage) each need their own typed authorization, distinct from the
# staging phrases, so an approval given for staging never applies them to live. Their recovery is forward only
# (supabase/recovery pause scripts, separately approved); their undo files are local development only.
#   live-steps.sh <step>      live-steps.sh --list      live-steps.sh --authorize <step>   (no file needed)
set -euo pipefail
STEPS="launch1-0078-0084 0085 rc-0086-0092 0093 0099 0100 0101 0102 0103 0104 0105 0106 0107 0108 0109 0110 0111 0112 0114"
[ "${1:-}" = --list ] && { echo "$STEPS"; exit 0; }
authorize_for() {
  case "$1" in
    0111) echo "apply 0111 photo pre-approval on live" ;;
    0112) echo "apply 0112 apple token storage on live" ;;
    0105|0106|0107|0108|0109|0110|0114) echo "apply $1 payments on live" ;;
    *)    echo none ;;
  esac
}
if [ "${1:-}" = --authorize ]; then
  case " $STEPS " in *" ${2:-} "*) authorize_for "$2"; exit 0 ;; esac
  echo "::error::unknown step '${2:-}' (steps: $STEPS)"; exit 1
fi
step="${1:?usage: live-steps.sh <step>|--list}"
case "$step" in
  launch1-0078-0084) nums="0078 0079 0080 0081 0082 0083 0084"
                     pre="supabase/live/launch1_preflight_live.sql part1"; post="supabase/live/launch1_postcheck_live.sql all" ;;
  0085)              nums="0085"
                     pre="supabase/live/0085_preflight.sql part1";          post="supabase/live/0085_postcheck.sql all" ;;
  rc-0086-0092)      nums="0086 0087 0088 0089 0090 0091 0092"
                     pre="supabase/live/rc_0086_0091_preflight.sql part1";  post="supabase/live/rc_0086_0091_postcheck.sql all" ;;
  0093)              nums="0093"
                     pre="supabase/live/pilot_0093_preflight.sql part1";    post="supabase/live/pilot_0093_postcheck.sql all" ;;
  0099)              nums="0099"
                     pre="supabase/live/staff_moves_preflight.sql status";  post="supabase/live/staff_moves_postcheck.sql status" ;;
  0100)              nums="0100"
                     pre="supabase/live/sports_0100_preflight.sql status";  post="supabase/live/sports_0100_postcheck.sql status" ;;
  0101)              nums="0101"
                     pre="supabase/live/photos_0101_preflight.sql status";  post="supabase/live/photos_0101_postcheck.sql status" ;;
  0102)              nums="0102"
                     pre="supabase/live/chat_0102_preflight.sql status";    post="supabase/live/chat_0102_postcheck.sql status" ;;
  0103)              nums="0103"
                     pre="supabase/live/privileges_0103_preflight.sql all"; post="supabase/live/privileges_0103_postcheck.sql all" ;;
  0104)              nums="0104"
                     pre="supabase/live/rebrand_0104_preflight.sql status"; post="supabase/live/rebrand_0104_postcheck.sql status" ;;
  0111)              nums="0111"
                     pre="supabase/live/preapproval_0111_preflight.sql status"; post="supabase/live/preapproval_0111_postcheck.sql status" ;;
  0112)              nums="0112"
                     pre="supabase/live/apple_0112_preflight.sql status"; post="supabase/live/apple_0112_postcheck.sql status" ;;
  0105|0106|0107|0108|0109|0110|0114)
                     # the M12 check files are numbered by part: 0105 → m12_1, … 0110 → m12_6, 0114 → m12_7
                     case $step in 0105) k=1 ;; 0106) k=2 ;; 0107) k=3 ;; 0108) k=4 ;; 0109) k=5 ;; 0110) k=6 ;; 0114) k=7 ;; esac
                     nums="$step"
                     pre="supabase/live/m12_${k}_${step}_preflight.sql part1"; post="supabase/live/m12_${k}_${step}_postcheck.sql all" ;;
  *) echo "::error::unknown step '$step' (steps: $STEPS)"; exit 1 ;;
esac
# the previous step's postcheck, from the order in STEPS
prev=none; last=""
for s in $STEPS; do [ "$s" = "$step" ] && break; last=$s; done
if [ -n "$last" ]; then prev=$(bash "$0" "$last" | sed -n 's/^postcheck: //p'); fi
files=""
for n in $nums; do
  # exactly one file per number, or nothing is applied
  set -- supabase/migrations/${n}_*.sql
  [ "$#" = 1 ] && [ -f "$1" ] || { echo "::error::migration $n: expected exactly one file, found: $*"; exit 1; }
  files="$files $1"
done
for c in "${pre%% *}" "${post%% *}"; do [ -f "$c" ] || { echo "::error::check file $c is missing"; exit 1; }; done
echo "migrations:$files"
echo "preflight: $pre"
echo "postcheck: $post"
echo "requires: $prev"
echo "authorize: $(authorize_for "$step")"
