#!/usr/bin/env bash
# Rehearses .github/workflows/live-db.yml LOCALLY: runs the workflow's own step scripts (read from the YAML) against a
# scratch database built like live (0001–0077 + the demo seed, no staging marker), through every rollout step to 0114
# (the payment steps 0105–0110 and 0114 included: one migration each, with its own live phrase).
# Never touches live or staging. Needs a local PostgreSQL reachable with the libpq variables:
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local password> bash .github/tests/live-db-rehearsal.sh
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD
S=courtbook_live_rehearsal; R=courtbook_live_reference; FAILS=0
export DB="postgresql:///$S"
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" -c "drop database if exists $R" >/dev/null 2>&1' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/live-db.yml')); r=[s['run'] for s in w['jobs']['live']['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1" "${2:-$ROOT}"; }
# run a workflow step's script as GitHub would (bash -e), from a checkout directory, with the given environment
run_step() { local name=$1 dir=$2; shift 2; (cd "$dir" && env "$@" bash -e -c "$(step "$name" "$dir")") 2>&1; }
APPLY="Apply one approved step (apply)"
fp() { psql -At -d "$1" -f "$ROOT/supabase/tests/schema_fingerprint.sql" | md5sum | cut -c1-12; }
snap() { psql -At -F'|' -d $S -f "$ROOT/supabase/live/live_snapshot.sql" | grep -v '^account_deletions|'; }
build() {  # <db> <last migration number to apply>
  psql -q -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
  psql -q -d "$1" -v ON_ERROR_STOP=1 -c "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz, add column if not exists banned_until timestamptz" >/dev/null || exit 2   # real Supabase's columns (0111 gate)
  for f in $(ls supabase/migrations/*.sql | sort); do
    n=$(basename "$f"); [ "${n:0:4}" \> "$2" ] && continue
    psql -q -d "$1" -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
    [ "${n:0:4}" = 0077 ] && { psql -q -d "$1" -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2; }
  done
}

build $S 0077
# the photo moderator 0111 requires (configuration C8): an account made before the snapshot, so the rollout's data
# comparison is unaffected; it is named a moderator just before 0111 (photo_moderators exists from 0101)
MOD=5a0e0111-0000-4000-8000-000000000001
psql -q -d $S -v ON_ERROR_STOP=1 -c "insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values ('$MOD', 'moderator-rehearsal@courtbook.test', now(), now())" >/dev/null || exit 2
psql -q -d $S -v ON_ERROR_STOP=1 -c "update profiles set roles = array_append(roles, 'admin') where id = '$MOD'" >/dev/null || exit 2
base=$(fp $S); snap_before=$(snap)
echo "start: 0001–0077 + seed (like live), schema $base"

# 1. at 0077 every later step's preflight refuses; a read-only check changes nothing
for st in 0085 rc-0086-0092 0093 0099 0100 0101 0102 0104 0105 0106 0107 0108 0109 0110 0111 0112 0114; do
  out=$(run_step "Preflight, read only (preflight)" "$ROOT" STEP=$st); [ $? != 0 ]; ok "preflight action for $st refuses at 0077 (previous step or own preflight)" $?
done
out=$(run_step "Preflight, read only (preflight)" "$ROOT" STEP=launch1-0078-0084); ok "preflight launch1-0078-0084 passes at 0077" $?
out=$(run_step "$APPLY" "$ROOT" STEP=0085); [ $? != 0 ] && echo "$out" | grep -q "the step before 0085 is not in place" && [ "$(fp $S)" = "$base" ]
ok "apply 0085 before launch-1: refused (launch-1 not in place), schema unchanged" $?

# (TLS: verified certificate and host name are proven with real handshakes by .github/tests/live-db-tls.sh)

# 2. a failure inside a step rolls the whole step back (planted error in 0083 of a scratch checkout)
mkdir -p "$TMP/co"; cp -r .github supabase "$TMP/co/"
echo "select 1/0;  -- rehearsal: planted failure" >> "$TMP/co/supabase/migrations/0083_cancel_only_before_start.sql"
out=$(run_step "$APPLY" "$TMP/co" STEP=launch1-0078-0084); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "rolled back as a whole: nothing was applied" && [ "$(fp $S)" = "$base" ]
ok "a failure in 0083 rolls back 0078–0082 too: schema unchanged" $?

# 3. a payment migration on the branch blocks every apply
rm -rf "$TMP/co"; mkdir -p "$TMP/co"; cp -r .github supabase "$TMP/co/"
echo "select 1;" > "$TMP/co/supabase/migrations/0094_rehearsal_planted.sql"
out=$(run_step "$APPLY" "$TMP/co" STEP=launch1-0078-0084); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "payment migration (0094–0098) is on this branch" && [ "$(fp $S)" = "$base" ]
ok "a 0094–0098 file on the branch: nothing applied" $?

# 4. a preflight STOP applies nothing (a check file that always fails)
rm -rf "$TMP/co"; mkdir -p "$TMP/co"; cp -r .github supabase "$TMP/co/"
echo "select 1, 'forced stop (rehearsal)', false, ''" > "$TMP/co/supabase/live/launch1_preflight_live.sql"
out=$(run_step "$APPLY" "$TMP/co" STEP=launch1-0078-0084); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "preflight failed: nothing was applied" && [ "$(fp $S)" = "$base" ]
ok "a preflight STOP: nothing applied, schema unchanged" $?

# 5. every step in order, each with its preflight and postcheck; before each, every LATER step is refused
ALL=$(bash .github/scripts/live-steps.sh --list)
later() { echo "$ALL" | tr ' ' '\n' | sed -n "/^$1\$/,\$p" | tail -n +2; }
auth() { bash .github/scripts/live-steps.sh --authorize "$1"; }
for st in $ALL; do
  if [ "$st" = 0105 ]; then
    # payments (M12): each step needs its OWN live phrase; a staging phrase, another step's phrase or none is refused
    # before anything touches the database, and a configured real provider stops the preflight (real payments stay off)
    here=$(fp $S)
    for bad in "" "apply 0105 payments on staging" "$(auth 0106)" "$(auth 0111)" "apply 0105 payments on live " "APPLY 0105 PAYMENTS ON LIVE"; do
      out=$(run_step "$APPLY" "$ROOT" STEP=0105 AUTHORIZE="$bad"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp $S)" = "$here" ]
      ok "apply 0105 with authorize '${bad:-(empty)}': refused, nothing applied" $?
    done
    psql -q -d postgres -c "alter database $S set app.payment_provider = 'rehearsal-real-provider'" >/dev/null
    out=$(run_step "$APPLY" "$ROOT" STEP=0105 AUTHORIZE="$(auth 0105)"); [ $? != 0 ] && echo "$out" | grep -q "0105 preflight failed: nothing was applied" && [ "$(fp $S)" = "$here" ]
    ok "apply 0105 with a real payment provider configured: the preflight refuses, nothing applied" $?
    psql -q -d postgres -c "alter database $S reset app.payment_provider" >/dev/null
  fi
  if [ "$st" = 0106 ]; then
    here=$(fp $S)
    rm -rf "$TMP/co"; mkdir -p "$TMP/co"; cp -r .github supabase "$TMP/co/"
    echo "select 1/0;  -- rehearsal: planted failure" >> "$TMP/co/supabase/migrations/0106_payment_reconciliation.sql"
    out=$(run_step "$APPLY" "$TMP/co" STEP=0106 AUTHORIZE="$(auth 0106)"); rc=$?
    [ $rc != 0 ] && echo "$out" | grep -q "rolled back as a whole: nothing was applied" && [ "$(fp $S)" = "$here" ]
    ok "0106 failing at its last statement: rolled back as a whole, schema as after 0105" $?
  fi
  if [ "$st" = 0111 ]; then
    # 0111's own authorization: missing, or the staging phrase, is refused before anything touches the database
    here=$(fp $S)
    out=$(run_step "$APPLY" "$ROOT" STEP=0111); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp $S)" = "$here" ]
    ok "apply 0111 without its phrase: refused, nothing applied" $?
    out=$(run_step "$APPLY" "$ROOT" STEP=0111 AUTHORIZE="apply 0111 photo pre-approval on staging"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp $S)" = "$here" ]
    ok "apply 0111 with the STAGING phrase: refused on live, nothing applied" $?
    out=$(run_step "$APPLY" "$ROOT" STEP=0111 AUTHORIZE="$(auth 0112)"); [ $? != 0 ] && [ "$(fp $S)" = "$here" ]
    ok "apply 0111 with 0112's phrase: refused, nothing applied" $?
    out=$(run_step "$APPLY" "$ROOT" STEP=0111 AUTHORIZE="$(auth 0111)"); [ $? != 0 ] && echo "$out" | grep -q "0111 preflight failed: nothing was applied" && [ "$(fp $S)" = "$here" ]
    ok "apply 0111 with uploads not held: the preflight refuses, nothing applied" $?
    # review 4 Dec: no moderator is needed for the schema-only migration; it is applied held, with no moderator named
    psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
  fi
  here=$(fp $S)
  for nx in $(later "$st"); do
    out=$(run_step "$APPLY" "$ROOT" STEP=$nx AUTHORIZE="$(auth $nx)"); [ $? != 0 ] && echo "$out" | grep -q "nothing was applied" && [ "$(fp $S)" = "$here" ]
    ok "before $st: apply $nx is refused, nothing applied" $?
  done
  out=$(run_step "$APPLY" "$ROOT" STEP=$st AUTHORIZE="$(auth $st)"); rc=$?
  want=3; [ "$st" = launch1-0078-0084 ] && want=2     # previous step's postcheck (none for the first), preflight, postcheck
  [ $rc = 0 ] && echo "$out" | grep -q "committed; running the postcheck" && [ "$(echo "$out" | grep -c 'every required check ok')" = $want ]
  ok "apply $st: previous step in place, preflight ok, committed, postcheck ok" $?
  [ $rc = 0 ] || { echo "$out" | tail -25; break; }
  here=$(fp $S)
  out=$(run_step "$APPLY" "$ROOT" STEP=$st AUTHORIZE="$(auth $st)"); [ $? != 0 ] && echo "$out" | grep -q "nothing was applied" && [ "$(fp $S)" = "$here" ]
  ok "apply $st again: refused, nothing applied" $?
done

# 6. the result is exactly the schema a straight build of every step's migrations gives; the data the rollout must not
# touch is unchanged
LAST=$(echo "$ALL" | tr ' ' '\n' | tail -1)
build $R "$LAST"
[ "$(fp $S)" = "$(fp $R)" ]; ok "schema after the rollout = a straight build through $LAST ($(fp $S))" $?
diff <(echo "$snap_before") <(snap) >/dev/null; ok "bookings, payments, accounts, clubs, courts and blocks unchanged" $?

# 7. the read-only actions run at the end state and change nothing
end=$(fp $S)
for name in "State (read only) (check)" "Postcheck, read only (postcheck)" "Deletion retry worker, read only (worker_check)" "Demo-club switch, read only (demo_switch_check)"; do
  out=$(run_step "$name" "$ROOT" STEP="$LAST"); ok "$name runs at $LAST" $?
done
[ "$(fp $S)" = "$end" ]; ok "the read-only actions changed nothing" $?

echo "$([ $FAILS = 0 ] && echo PASS || echo FAILED): $FAILS failure(s)"
[ $FAILS = 0 ]
