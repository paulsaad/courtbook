#!/usr/bin/env bash
# 14 Dec (WS16/WS44): every club090 suite, one after another, on club090 built at the release stage. LOCAL ONLY. Writes
# one line per suite and a summary. 16 Dec night: the release stage is s9 (0136-0149, then 0150-0153; build.sh S9=1),
# checked against backend-manifest-0150.json; the suites that copy courtbook_test need the core suite run first
# (supabase/tests/run.sh).
#   PSQL="sudo -u postgres psql" OUT=/tmp/c090 bash supabase/tests/club090/run_all.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; OUT=${OUT:-/tmp/club090-all}; mkdir -p "$OUT"; chmod 777 "$OUT"
LIMIT=${LIMIT:-1500}
WANT=$(python3 -c "import json; print(json.load(open('docs/club/090/backend-manifest-0150.json'))['schema']['after_local_build'])")
S9=1 PSQL="$PSQL" bash supabase/tests/club090/build.sh club090 > "$OUT/build.log" 2>&1 || { cat "$OUT/build.log"; exit 2; }
grep -q "stage s9 (0153 last), schema $WANT" "$OUT/build.log" || { echo "STOP: club090 is not the release stage s9 ($WANT)"; cat "$OUT/build.log"; exit 2; }
tail -1 "$OUT/build.log"
# sustained_ws7 is the 30-minute campaign (run on its own); build.sh is the builder
# draft_map.sh is a sourced helper, not a suite
SUITES=$(ls supabase/tests/club090/*.sh | xargs -n1 basename | grep -vE '^(build|sustained_ws7|run_all|draft_map)\.sh$')
pass=0; fail=0; tout=0; : > "$OUT/summary.txt"
for s in $SUITES; do
  t0=$(date +%s)
  SKIP_BUILD_DB=1 PSQL="$PSQL" timeout "$LIMIT" bash "supabase/tests/club090/$s" > "$OUT/${s%.sh}.log" 2>&1; rc=$?
  # a suite that rebuilt club090 itself must have left it at the release stage
  stage=$($PSQL -X -At -d postgres -c "select shobj_description(oid, 'pg_database') from pg_database where datname = 'club090'")
  dt=$(( $(date +%s) - t0 ))
  if [ $rc = 124 ]; then r=TIMEOUT; tout=$((tout+1)); elif [ $rc = 0 ]; then r=PASS; pass=$((pass+1)); else r=FAIL; fail=$((fail+1)); fi
  last=$(grep -E "checks?|passed|PASS|FAIL|ok|caught" "$OUT/${s%.sh}.log" | tail -1 | cut -c1-110)
  printf '%-28s %-7s %4ss  [%s]  %s\n' "$s" "$r" "$dt" "$stage" "$last" | tee -a "$OUT/summary.txt"
  case "$stage" in *"s9 (0153 last)"*) ;; *) echo "  (club090 left at another stage: rebuilding)"; S9=1 PSQL="$PSQL" bash supabase/tests/club090/build.sh club090 >/dev/null 2>&1;; esac
done
echo "suites: $((pass+fail+tout)), passed $pass, failed $fail, timeout $tout" | tee -a "$OUT/summary.txt"
[ $fail = 0 ] && [ $tout = 0 ]
