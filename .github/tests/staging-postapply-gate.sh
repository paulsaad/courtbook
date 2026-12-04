#!/usr/bin/env bash
# The post-apply checks (api, smoke, cancel) of staging-db.yml's apply run only when nothing on the branch is pending
# (4 Dec): after an intermediate step the database is deliberately behind the branch's code. LOCAL ONLY.
#   sudo -u postgres env PATH=$PATH bash .github/tests/staging-postapply-gate.sh
set -u
cd "$(dirname "$0")/../.."
S=courtbook_postapply; FAILS=0
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
trap 'psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
W=.github/workflows/staging-db.yml
cond() { python3 -c "import sys,yaml; w=yaml.safe_load(open('$W')); r=[s.get('if','') for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1; print(r[0])" "$1"; }
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open('$W')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1; print(r[0])" "$1"; }
G="(inputs.action == 'apply' && steps.complete.outputs.complete == 'true')"
for n in "Build this branch's web app against staging (api)" "Checks through Supabase's API and the payment route (api)" \
         "Booking-protection checks on staging" "Cancellation and refunds (cancel)"; do
  c=$(cond "$n")
  echo "$c" | grep -qF "$G" && ! echo "$c" | sed "s/$(printf '%s' "$G" | sed 's/[][\.*^$/]/\\&/g')//" | grep -q "inputs.action == 'apply'"
  ok "'$n' runs after apply only when the database is complete for the branch" $?
done
c=$(cond "Is the database now complete for this branch (apply)")
[ "$c" = "inputs.action == 'apply' && steps.apply.outcome == 'success'" ]; ok "the completeness step runs only after a successful apply" $?
# the completeness step itself, on a scratch database
psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
psql -q -d $S -c "create schema staging_meta; create table staging_meta.applied (name text primary key)" >/dev/null
export DB="postgresql:///$S"
run() { local out; out=$(mktemp); (GITHUB_OUTPUT=$out bash -e -c "$(step "Is the database now complete for this branch (apply)")") >/dev/null 2>&1; cat "$out"; rm -f "$out"; }
for f in $(ls supabase/migrations/*.sql | sort); do n=$(basename "$f"); [[ "${n:0:4}" > 0103 ]] && continue; psql -q -d $S -c "insert into staging_meta.applied values ('$n')"; done
[ "$(run)" = "complete=false" ]; ok "after 0103 (0104 … 0114 still pending): complete=false, the checks are skipped" $?
for f in $(ls supabase/migrations/*.sql | sort); do n=$(basename "$f"); [[ "${n:0:4}" > 0112 ]] && continue; psql -q -d $S -c "insert into staging_meta.applied values ('$n') on conflict do nothing"; done
[ "$(run)" = "complete=false" ]; ok "after 0112 (0114 still pending): complete=false" $?
for f in supabase/migrations/*.sql; do psql -q -d $S -c "insert into staging_meta.applied values ('$(basename "$f")') on conflict do nothing"; done
[ "$(run)" = "complete=true" ]; ok "after 0114 (nothing pending): complete=true, the checks run in the same run" $?
echo; [ $FAILS = 0 ] && echo "STAGING POST-APPLY GATE: PASS" || { echo "STAGING POST-APPLY GATE: $FAILS failure(s)"; exit 1; }
