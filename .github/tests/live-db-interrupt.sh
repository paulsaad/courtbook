#!/usr/bin/env bash
# Interrupted and failed releases, LOCALLY: the live workflow's own apply script (read from live-db.yml) against a
# scratch database built like live (0001–0077 + seed), with the connection cut at chosen points by a local proxy.
#   I0  a SQL error in the migration                                → the database reports the transaction aborted:
#                                                                       "nothing was applied", schema unchanged
#   I1  connection lost in the middle of the migration transaction  → nothing applied; the message says so; a re-run applies
#   I2  connection lost after the server committed (answer lost)     → the step IS applied; the message must not say
#                                                                       "nothing was applied"; a re-run is refused
#   I2b the same, and the database then stays unreachable           → "state could not be determined", never "nothing applied"
#   I4  the ambiguous case: committed, answer lost, the step's postcheck FAILS and its preflight still PASSES
#       (a check-based guess would say "nothing applied")          → the database reports committed: "IS APPLIED"
#   I3  the postcheck fails after a successful commit                 → reported as applied-but-unverified; the next
#                                                                       step is refused until the postcheck passes
# Never touches live or staging. Needs a local PostgreSQL on 127.0.0.1:5432 reachable with PGUSER/PGPASSWORD:
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local password> bash .github/tests/live-db-interrupt.sh
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD; S=courtbook_live_interrupt; FAILS=0; PORT=$((30000 + RANDOM % 20000))
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
TMP=$(mktemp -d); PROXY=
trap '[ -n "$PROXY" ] && kill $PROXY 2>/dev/null; rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/live-db.yml')); r=[s['run'] for s in w['jobs']['live']['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1" "${2:-$ROOT}"; }
run_step() { local name=$1 dir=$2; shift 2; (cd "$dir" && env "$@" bash -e -c "$(step "$name" "$dir")") 2>&1; }
APPLY="Apply one approved step (apply)"
fp() { psql -At -d $S -f "$ROOT/supabase/tests/schema_fingerprint.sql" | md5sum | cut -c1-12; }
build() {
  psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
  psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
  for f in $(ls supabase/migrations/*.sql | sort); do
    n=$(basename "$f"); [ "${n:0:4}" \> 0077 ] && continue
    psql -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
    [ "${n:0:4}" = 0077 ] && { psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2; }
  done
}
proxy() { [ -n "$PROXY" ] && kill $PROXY 2>/dev/null; python3 -I .github/tests/pg-cut-proxy.py $PORT 5432 "$1" > "$TMP/proxy.log" 2>&1 & PROXY=$!; sleep 0.5; }
VIA="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:$PORT/$S?sslmode=disable"
DIRECT="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:5432/$S?sslmode=disable"
post_ok() { bash .github/scripts/run-check.sh "$DIRECT" supabase/live/launch1_postcheck_live.sql all >/dev/null 2>&1; }

# I0 a SQL error inside the transaction (a broken copy of 0083 in a scratch checkout)
build; base=$(fp)
git -C "$ROOT" worktree add -q --detach "$TMP/co0" HEAD 2>/dev/null || cp -r "$ROOT" "$TMP/co0"
cp -r "$ROOT/.github/." "$TMP/co0/.github/"   # the workflow as in this working tree, not as last committed
cp supabase/migrations/0083_*.sql "$TMP/co0/supabase/migrations/"
printf "\nselect 1/0;\n" >> "$TMP/co0/supabase/migrations/0083_cancel_only_before_start.sql"
out=$(run_step "$APPLY" "$TMP/co0" STEP=launch1-0078-0084 DB="$DIRECT"); rc=$?
[ $rc != 0 ] && [ "$(fp)" = "$base" ] && echo "$out" | grep -q "status reported by the database: aborted" && echo "$out" | grep -q "nothing was applied (the database reports its transaction aborted)"
ok "I0 a SQL error: the database reports the transaction aborted, nothing applied, schema unchanged" $?
git -C "$ROOT" worktree remove --force "$TMP/co0" 2>/dev/null

# I1 cut in the middle of the transaction
build; base=$(fp)
proxy before-commit
out=$(run_step "$APPLY" "$ROOT" STEP=launch1-0078-0084 DB="$VIA"); rc=$?
grep -q "^cut:" "$TMP/proxy.log"; cut=$?
[ $cut = 0 ] && [ $rc != 0 ] && [ "$(fp)" = "$base" ] && echo "$out" | grep -q "nothing was applied"
ok "I1 connection cut mid-transaction: the server rolled back (schema unchanged) and the workflow says nothing was applied" $?
out=$(run_step "$APPLY" "$ROOT" STEP=launch1-0078-0084 DB="$DIRECT"); rc=$?
[ $rc = 0 ] && post_ok; ok "I1 a plain re-run then applies the step and its postcheck passes" $?

# I2 cut after the server committed
build; base=$(fp)
proxy after-commit
out=$(run_step "$APPLY" "$ROOT" STEP=launch1-0078-0084 DB="$VIA"); rc=$?
grep -q "^cut:" "$TMP/proxy.log"; cut=$?
[ $cut = 0 ] && [ $rc != 0 ] && [ "$(fp)" != "$base" ] && post_ok
ok "I2 the answer to COMMIT is lost: the job fails, yet the step IS applied (postcheck passes)" $?
echo "$out" | grep -q "nothing was applied"; [ $? != 0 ]
ok "I2 the workflow does not claim 'nothing was applied' when the commit may have happened" $?
echo "$out" | grep -q "status reported by the database: committed" && echo "$out" | grep -q "IS APPLIED (the database reports its transaction committed)"
ok "I2 it reports the step as applied, on the database's own word (txid_status = committed)" $?
out=$(run_step "$APPLY" "$ROOT" STEP=launch1-0078-0084 DB="$DIRECT"); [ $? != 0 ]
ok "I2 a re-run of the same step is refused (its preflight no longer passes)" $?

# I2b cut after the commit, and the database stays unreachable for the job
build; base=$(fp)
proxy after-commit-down
out=$(run_step "$APPLY" "$ROOT" STEP=launch1-0078-0084 DB="$VIA"); rc=$?
[ $rc != 0 ] && [ "$(fp)" != "$base" ] && echo "$out" | grep -q "could not be determined" && ! echo "$out" | grep -q "nothing was applied"
ok "I2b the commit happened and the database is then unreachable: the job says the state could not be determined, not 'nothing applied'" $?

# I4 the ambiguous case: preflight that still passes after the step, postcheck that fails, answer to COMMIT lost
build; base=$(fp)
git -C "$ROOT" worktree add -q --detach "$TMP/co4" HEAD 2>/dev/null || cp -r "$ROOT" "$TMP/co4"
cp -r "$ROOT/.github/." "$TMP/co4/.github/"   # the workflow as in this working tree, not as last committed
printf "select 1, 'always passes', true, 'test';\n" > "$TMP/co4/supabase/live/launch1_preflight_live.sql"
cp supabase/live/launch1_postcheck_live.sql "$TMP/co4/supabase/live/"
printf "\nselect 'injected failing check', false, 'test';\n" >> "$TMP/co4/supabase/live/launch1_postcheck_live.sql"
proxy after-commit
out=$(run_step "$APPLY" "$TMP/co4" STEP=launch1-0078-0084 DB="$VIA"); rc=$?
pre_still=$(bash "$ROOT/.github/scripts/run-check.sh" "$DIRECT" "$TMP/co4/supabase/live/launch1_preflight_live.sql" part1 >/dev/null 2>&1; echo $?)
post_now=$(bash "$ROOT/.github/scripts/run-check.sh" "$DIRECT" "$TMP/co4/supabase/live/launch1_postcheck_live.sql" all >/dev/null 2>&1; echo $?)
[ "$pre_still" = 0 ] && [ "$post_now" != 0 ] && [ "$(fp)" != "$base" ]
ok "I4 setup: committed, the preflight still passes and the postcheck fails (the case a check-based guess gets wrong)" $?
[ $rc != 0 ] && echo "$out" | grep -q "IS APPLIED (the database reports its transaction committed)" && ! echo "$out" | grep -q "nothing was applied"
ok "I4 the workflow reports IS APPLIED from the database's transaction status, never 'nothing was applied'" $?
git -C "$ROOT" worktree remove --force "$TMP/co4" 2>/dev/null

# I3 postcheck fails after a successful commit (simulated by an extra required row that is false)
build; base=$(fp)
git -C "$ROOT" worktree add -q --detach "$TMP/co" HEAD 2>/dev/null || cp -r "$ROOT" "$TMP/co"
cp -r "$ROOT/.github/." "$TMP/co/.github/"   # the workflow as in this working tree, not as last committed
cp supabase/live/launch1_postcheck_live.sql "$TMP/co/supabase/live/" 2>/dev/null
printf "\nselect 'injected failing check', false, 'test';\n" >> "$TMP/co/supabase/live/launch1_postcheck_live.sql"
kill $PROXY 2>/dev/null; PROXY=
out=$(run_step "$APPLY" "$TMP/co" STEP=launch1-0078-0084 DB="$DIRECT"); rc=$?
[ $rc != 0 ] && [ "$(fp)" != "$base" ] && echo "$out" | grep -q "IS APPLIED (committed) but its postcheck failed"
ok "I3 postcheck failure after commit: the job fails and says the step IS applied, nothing undone automatically" $?
out=$(run_step "$APPLY" "$TMP/co" STEP=0085 DB="$DIRECT"); [ $? != 0 ] && echo "$out" | grep -q "the step before 0085 is not in place"
ok "I3 the next step is refused while the previous step's postcheck fails" $?
git -C "$ROOT" worktree remove --force "$TMP/co" 2>/dev/null

echo; [ $FAILS = 0 ] && echo "all interruption tests passed" || { echo "$FAILS failed"; exit 1; }
