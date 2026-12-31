#!/usr/bin/env bash
# The whole local test matrix, each suite exactly ONCE with its intended arguments. LOCAL ONLY (local PostgreSQL via
# sudo -u postgres, scratch databases; never staging or live). Exit 0 and "ALL GREEN" only when every suite passed.
#   bash supabase/tests/run_all_local.sh [out_dir]
#
# Why explicit rather than "every *.sh": two suites need arguments to test this tree —
#   - audit/run_audit.sh defaults to the live-equivalent schema (origin/mobile-m2-native, 0001–0066); its checks follow
#     this tree, so it is run with HEAD (the default run is a different question: what live has, for docs/audit);
#   - m86/pipeline_e2e.sh needs the "pg" package (PG_MODULE), installed here once if missing.
# Helpers (build_db.sh, start/stop, staging_* and rehearsal scripts that need staging) are not suites.
set -u
cd "$(dirname "$0")/../.."
OUT=${1:-/tmp/courtbook-matrix}; rm -rf "$OUT"; mkdir -p "$OUT"; : > "$OUT/summary.txt"
export PSQL="sudo -u postgres psql"
export PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules}
sudo service postgresql start >/dev/null 2>&1
if [ ! -d "$PG_MODULE/pg" ]; then
  mkdir -p "$(dirname "$PG_MODULE")" && (cd "$(dirname "$PG_MODULE")" && npm init -y >/dev/null && npm install --no-audit --no-fund pg@8 >/dev/null) \
    || { echo "could not install pg into $PG_MODULE"; exit 2; }
fi
# Autovacuum off while the matrix runs, put back on exit. Suites build hundreds of scratch databases with DDL; on
# 25 Nov an autovacuum ANALYZE of a freshly built table deadlocked once with the next migration's DROP POLICY and the
# migration lost (m85 rehearsal "cannot build: 0032"). A real failure, but of this machine's housekeeping, not of the
# code under test. LOCAL cluster only.
av=$(sudo -u postgres psql -At -c "show autovacuum")
sudo -u postgres psql -q -c "alter system set autovacuum = off" -c "select pg_reload_conf()" >/dev/null
trap 'sudo -u postgres psql -q -c "alter system set autovacuum = $av" -c "select pg_reload_conf()" >/dev/null 2>&1' EXIT
fails=0; total=0
# WS9 (9 Dec): a few suites rebuild courtbook_test from an older revision in a throwaway worktree (staff_moves,
# candidate). Before each suite the base gets this tree's test shims back, and with LEGACY_CLOSED=1 the closed door.
rebase() {
  local sq="sudo -u postgres psql -At -d courtbook_test -c"
  [ -f supabase/tests/fixtures/legacy_shims.sql ] || return 0
  [ "$($sq "select to_regprocedure('reserve_quoted(uuid,timestamptz,timestamptz,uuid,jsonb)') is not null" 2>/dev/null)" = t ] || return 0   # an old base: leave it
  local did=""
  if [ "$($sq "select to_regprocedure('t_hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)') is not null" 2>/dev/null)" != t ]; then
    sudo -u postgres psql -q -d courtbook_test -v ON_ERROR_STOP=1 -f supabase/tests/fixtures/legacy_shims.sql >/dev/null 2>&1 && did="test shims"
  fi
  if [ "${LEGACY_CLOSED:-}" = 1 ] && [ "$($sq "select value from app_settings where key = 'legacy_booking'" 2>/dev/null)" = allowed ]; then
    $sq "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null 2>&1 && did="${did:+$did, }legacy door closed"
  fi
  [ -n "$did" ] && echo "  (base restored before the next suite: $did)" >> "$OUT/summary.txt"
  return 0
}
run() { local name=$1; shift; local t0; t0=$(date +%s); total=$((total+1))
  sudo service postgresql status >/dev/null 2>&1 || sudo service postgresql start >/dev/null 2>&1
  [ "$name" = run.sh ] || rebase
  timeout "${TMO:-1500}" "$@" > "$OUT/$name.log" 2>&1; local rc=$?
  [ $rc = 0 ] || fails=$((fails+1))
  printf "%-36s %-4s %4ss  %s\n" "$name" "$([ $rc = 0 ] && echo ok || echo FAIL)" "$(( $(date +%s) - t0 ))" \
    "$(grep -v '^\s*$' "$OUT/$name.log" | tail -1 | cut -c1-100)" | tee -a "$OUT/summary.txt"; }
# 8 Dec (WS4): helpers that need arguments are not suites: photo/pre0117.sh (called by races/photo_races.sh and
# races/photo_preapproval.sh with their scratch database) and chat_privacy/volume.sh (run below with a stated volume).
# candidate/run.sh is HISTORICAL (its header: the 0.5.0 set, it applies the retired 0094-0098); retired from the matrix,
# its coverage is the individual suites here plus candidate/release_set.sh (now the 0.8.0 set).
skip='^supabase/tests/(run\.sh|run_all_local\.sh|audit/(build_db|run_audit)\.sh|m86/pipeline_e2e\.sh|api/.*|launch1/rehearsal.*|.*staging_.*|.*live_blocks.*|photo/pre0117\.sh|chat_privacy/volume\.sh|candidate/run\.sh)$'

run run.sh bash supabase/tests/run.sh                                       # builds courtbook_test, the base of the others
for f in $(find supabase/tests -name "*.sh" | sort | grep -vE "$skip"); do
  run "$(echo "${f#supabase/tests/}" | sed 's|/|__|g')" bash "$f"
done
[ -f supabase/tests/races/booking_races.sh ] && run races__booking_races_fee env FEE=1 bash supabase/tests/races/booking_races.sh
run m86__pipeline_e2e bash supabase/tests/m86/pipeline_e2e.sh
run chat_privacy__volume_small env PGHOST=/var/run/postgresql PGUSER=postgres NODE_PATH=$PG_MODULE sudo -E -u postgres bash supabase/tests/chat_privacy/volume.sh 2000 2000 200
run audit__run_audit_HEAD bash supabase/tests/audit/run_audit.sh HEAD
for s in journey security native gateway gateway2 ledger review357 push_api; do   # 10 Dec: review #357 A/B/C; 0124 shapes
  [ -f "supabase/tests/api/$s.mjs" ] && run "api__$s" env SCRIPT=$s.mjs bash supabase/tests/api/journey.sh
done
# Workflow rehearsals (8 Dec, WS4): each run the way its header says. With LOCAL_PGPASSWORD (the local postgres user's
# password, TCP on 127.0.0.1) they run as the checkout's owner with PGHOST/PGUSER/PGPASSWORD, which staging-050-steps
# (writes a planted file into the checkout) needs.
# Every other rehearsal runs as postgres, as before (backup-restore-precheck's initdb refuses root). Without
# LOCAL_PGPASSWORD it runs as postgres too and reports its own missing-environment error. The production rollout has its own
# rehearsal: supabase/tests/promotion/prod_rollout_rehearsal.sh (29 Dec; it replaces live-db-rehearsal and live-db-interrupt).
# release-tree-evidence.sh is a release-time TOOL (it compares a named release's candidate, deploy and rollback refs with
# the live branch), not a suite: it is not run here.
for t in .github/tests/*.sh; do
  [ -f "$t" ] || continue
  case "$(basename "$t")" in release-tree-evidence.sh) continue;; esac
  case "$(basename "$t")" in staging-050-steps.sh) tcp=1;; *) tcp=0;; esac
  if [ $tcp = 1 ] && [ -n "${LOCAL_PGPASSWORD:-}" ]; then run "workflow__$(basename "$t" .sh)" env PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD="$LOCAL_PGPASSWORD" PATH="$PATH" bash "$t"
  else run "workflow__$(basename "$t" .sh)" sudo -u postgres env PATH="$PATH" bash "$t"; fi
done
run web__tsc npx tsc --noEmit
run web__vitest npx vitest run
run app__tsc bash -c "cd mobile && npx tsc --noEmit -p ."
run app__jest bash -c "cd mobile && npx jest --silent --forceExit"     # --forceExit: a known open handle keeps jest alive after the run
echo "$((total-fails)) of $total suites passed" | tee -a "$OUT/summary.txt"
[ $fails = 0 ] && echo "ALL GREEN" | tee -a "$OUT/summary.txt"
[ $fails = 0 ]
