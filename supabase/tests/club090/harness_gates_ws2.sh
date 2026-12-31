#!/usr/bin/env bash
# WS2 (14 Dec): the test harness refuses any database that is not the release schema. In a scratch worktree of THIS
# commit, each variant builds a scratch database with club090/build.sh and is judged by the same rule run_all.sh and
# the core suite (EXPECT_FINGERPRINT) use: the schema fingerprint must be ae0d9b04… and the stage must be final.
#   V1 the release stage as reviewed                         → accepted
#   V2 draft 0144 left out                                   → refused
#   V3 a draft missing (0147 staff close)                    → refused
#   V4 0144 not last (applied before 0153)                   → refused
#   V5 an applied migration changed (0135, one function)     → refused
#   V6 an extra migration in the folder                      → refused
#   V7 a draft changed (0148 shorten = numbered 0144: one refusal removed) → refused
# (16 Dec night, WS12) the drafts are read through their numbered files (draft_map.sh); judged stage "final (0149 last)"
# LOCAL ONLY. ~2 min per variant.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/harness_gates_ws2.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; WANT=ae0d9b0491245be5e59a8613edd449c6
ROOT=$(pwd); W=$(mktemp -d /tmp/gates.XXXXXX); git worktree add -q --detach "$W/t" HEAD || exit 2
trap 'git -C "$ROOT" worktree remove --force "$W/t" >/dev/null 2>&1; rm -rf "$W"; for i in 1 2 3 4 5 6 7; do $PSQL -X -q -d postgres -c "drop database if exists club090_gate_$i" >/dev/null 2>&1; done' EXIT
n=0; f=0
judge() {  # variant, expected (accept|refuse), build output
  n=$((n+1)); local fp stage got
  fp=$(echo "$3" | grep -o 'schema [0-9a-f]\{32\}' | tail -1 | cut -d' ' -f2); stage=$(echo "$3" | grep -o 'stage [a-z]* ([^)]*)' | tail -1)
  if [ "$fp" = "$WANT" ] && [ "$stage" = "stage final (0149 last)" ]; then got=accept; else got=refuse; fi
  local why; why=$(echo "$3" | grep -m1 -E "ERROR|failed" | sed 's/^.*ERROR: *//' | cut -c1-110)
  if [ "$got" = "$2" ]; then echo "ok   $1: $got (schema ${fp:-none}, ${stage:-no stage})${why:+ — build stopped: $why}"; else f=$((f+1)); echo "FAIL $1: wanted $2, got $got (schema ${fp:-none}, ${stage:-no stage})"; fi
}
build() { (cd "$W/t" && env "$@" PSQL="$PSQL" bash supabase/tests/club090/build.sh "$DBN" 2>&1 | tail -3); }
reset() { (cd "$W/t" && git checkout -q -- . && git clean -qfd supabase); }
PLAN=supabase/tests/club090/stage_plan.txt
DBN=club090_gate_1; judge "V1 the release stage as reviewed" accept "$(build X=1)"; reset
DBN=club090_gate_2; judge "V2 draft 0144 left out" refuse "$(build DRAFT_0144=0)"; reset
DBN=club090_gate_3; (cd "$W/t" && sed -i 's# supabase/drafts/0147_staff_close.sql##' $PLAN); judge "V3 a draft missing (0147)" refuse "$(build X=1)"; reset
# V4: 0144 moved before 0153 in the final stage; build.sh adds 0144 last only when it is not already in the list, so
# the list is applied as given here (DRAFTS=all, explicit list via the plan)
DBN=club090_gate_4; (cd "$W/t" && python3 - "$PLAN" <<'PY'
import sys
p = sys.argv[1]; lines = open(p).read().splitlines(); last = lines[-1].split()
files = last[1:]; g = [x for x in files if "0144_" in x][0]; files.remove(g); files.insert(files.index([x for x in files if "0153_" in x][0]), g)
lines[-1] = " ".join([last[0]] + files); open(p, "w").write("\n".join(lines) + "\n")
PY
python3 - <<'PY'
p = "supabase/tests/club090/build.sh"; s = open(p).read()
s = s.replace(" | grep -v 0144_ | tr '\\n' ' ')", " | tr '\\n' ' ')", 1)
s = s.replace('[ "${DRAFT_0144:-1}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && DRAFT_LIST="$DRAFT_LIST supabase/drafts/0144_internal_helper_grants.sql"', ":", 1)
open(p, "w").write(s)
PY
); out=$(build X=1); echo "     (V4 applied: $(echo "$out" | grep -o 'drafts [0-9 ]*' | head -1))"; judge "V4 0144 not last" refuse "$out"; reset
DBN=club090_gate_5; (cd "$W/t" && f=$(ls supabase/migrations/0135_*.sql) && printf '\ncreate or replace function public.zz_gate_v5() returns int language sql as $$ select 1 $$;\n' >> "$f"); judge "V5 an applied migration changed (0135)" refuse "$(build X=1)"; reset
DBN=club090_gate_6; (cd "$W/t" && printf 'create table public.zz_gate_v6 (x int);\n' > supabase/migrations/0136_zz_extra.sql); judge "V6 an extra migration in the folder" refuse "$(build X=1)"; reset
DBN=club090_gate_7; (cd "$W/t" && sed -i "0,/raise exception 'collected_exceeds_new_price'/s//raise exception 'collected_exceeds_new_pricX'/" supabase/migrations/0144_shorten_booking.sql && ! git diff --quiet); judge "V7 a draft changed (0148)" refuse "$(build X=1)"; reset
echo
echo "HARNESS GATES (WS2): $((n - f)) of $n variants judged as expected"
[ $f -eq 0 ] && echo "HARNESS GATES: PASS" || { echo "HARNESS GATES: FAIL"; exit 1; }
