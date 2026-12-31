#!/usr/bin/env bash
# The post-apply checks (api, smoke, cancel) of staging-db.yml's apply run only when nothing on the branch is pending
# (4 Dec): after an intermediate step the database is deliberately behind the branch's code. LOCAL ONLY.
#   sudo -u postgres env PATH=$PATH bash .github/tests/staging-postapply-gate.sh
set -u
cd "$(dirname "$0")/../.."
S=courtbook_postapply; FAILS=0
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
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
GATE="Is the database now complete for this branch (apply)"
run() { local out; out=$(mktemp); (GITHUB_OUTPUT=$out bash -e -c "$(step "$GATE")") >/dev/null 2>&1; cat "$out"; rm -f "$out"; }
# the step in a scratch copy of the checkout whose planner (or migrations folder) is replaced: "<rc> <output file>"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
runin() { local co=$1 out; out=$(mktemp); (cd "$co" && GITHUB_OUTPUT=$out bash -e -c "$(step "$GATE")") > "$TMP/log" 2>&1; echo "$? $(tr '\n' ' ' < "$out")"; rm -f "$out"; }
scratch() { rm -rf "$TMP/co"; mkdir -p "$TMP/co"; cp -r .github supabase "$TMP/co/"; }
refused() { set -- $1; [ "$1" != 0 ] && [ -z "${2:-}" ] && grep -q "::error::" "$TMP/log"; }   # failed, no output at all, an error printed
for f in $(ls supabase/migrations/*.sql | sort); do n=$(basename "$f"); [[ "${n:0:4}" > 0103 ]] && continue; psql -q -d $S -c "insert into staging_meta.applied values ('$n')"; done
[ "$(run)" = "complete=false" ]; ok "after 0103 (0104 … 0114 still pending): complete=false, the checks are skipped" $?
for f in $(ls supabase/migrations/*.sql | sort); do n=$(basename "$f"); [[ "${n:0:4}" > 0112 ]] && continue; psql -q -d $S -c "insert into staging_meta.applied values ('$n') on conflict do nothing"; done
[ "$(run)" = "complete=false" ]; ok "after 0112 (0114 still pending): complete=false" $?
for f in supabase/migrations/*.sql; do psql -q -d $S -c "insert into staging_meta.applied values ('$(basename "$f")') on conflict do nothing"; done
[ "$(run)" = "complete=true" ]; ok "after 0114 (nothing pending): complete=true, the checks run in the same run" $?
# fail closed (review of #229, 4 Dec): any planner failure or unreadable answer fails the step and sets nothing, so
# the checks never run on a guess. Run with the database at 0112 (one migration pending) and at 0114 (none pending).
for state in 0112 all; do
  psql -q -d $S -c "truncate staging_meta.applied" >/dev/null
  for f in $(ls supabase/migrations/*.sql | sort); do n=$(basename "$f"); [ $state = all ] || [[ ! "${n:0:4}" > $state ]] || continue; psql -q -d $S -c "insert into staging_meta.applied values ('$n')"; done
  scratch; printf '#!/usr/bin/env bash\necho "0114_m12_platform_fault_and_owed_back.sql"\nexit 3\n' > "$TMP/co/.github/scripts/staging-plan.sh"
  refused "$(runin "$TMP/co")"; ok "[$state] the planner exits non-zero (even with a well-formed line): refused, nothing set, error printed" $?
  scratch; printf '#!/usr/bin/env bash\necho "(none: every migration on this branch is applied; highest applied 0114)"\nexit 1\n' > "$TMP/co/.github/scripts/staging-plan.sh"
  refused "$(runin "$TMP/co")"; ok "[$state] the planner says 'none' but exits non-zero: refused (never complete=true)" $?
  scratch; printf '#!/usr/bin/env bash\nexit 0\n' > "$TMP/co/.github/scripts/staging-plan.sh"
  refused "$(runin "$TMP/co")"; ok "[$state] the planner prints nothing and exits 0: refused" $?
  scratch; printf '#!/usr/bin/env bash\necho "psql: connection lost"\nexit 0\n' > "$TMP/co/.github/scripts/staging-plan.sh"
  refused "$(runin "$TMP/co")"; ok "[$state] the planner prints something that is not its answer, exit 0: refused" $?
  scratch; printf '#!/usr/bin/env bash\necho "(none: every migration on this branch is applied; highest applied 0114)"\necho "0114_m12_platform_fault_and_owed_back.sql"\n' > "$TMP/co/.github/scripts/staging-plan.sh"
  refused "$(runin "$TMP/co")"; ok "[$state] 'none' and a pending file together (contradiction): refused" $?
  scratch; rm -rf "$TMP/co/supabase/migrations"
  refused "$(runin "$TMP/co")"; ok "[$state] the real planner without a migrations folder (it would print 'none'): refused, never complete=true" $?
done
psql -q -d $S -c "alter table staging_meta.applied rename to applied_gone" >/dev/null
scratch; refused "$(runin "$TMP/co")"; ok "staging_meta.applied unreadable: refused before the planner runs" $?
psql -q -d $S -c "alter table staging_meta.applied_gone rename to applied" >/dev/null
scratch; r=$(runin "$TMP/co"); [ "$r" = "0 complete=true " ]; ok "control: the unchanged scratch copy, nothing pending: complete=true" $?

echo; [ $FAILS = 0 ] && echo "STAGING POST-APPLY GATE: PASS" || { echo "STAGING POST-APPLY GATE: $FAILS failure(s)"; exit 1; }
