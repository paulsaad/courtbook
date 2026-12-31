#!/usr/bin/env bash
# WS2 lock-order audit under real concurrency (lock_audit.mjs) on a scratch copy of the local replica, dropped after.
# LOCAL ONLY.  PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/locks/lock_audit.sh
# SIMS=n simultaneous rounds per scenario (default 6). INJECT=0 skips the sleep-injected interleaving (L07i). LOG=file
# writes every call (outcome, SQLSTATE, milliseconds).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_locks
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
# CONTROL=norecheck: start_payment_attempt without the closure check under the player lock (9 Dec): L07i must FAIL
# (a deadlock between a payment start and the deletion data step)
if [ "${CONTROL:-}" = norecheck ]; then
  def=$($PSQL -At -d $DB -c "select pg_get_functiondef('public.start_payment_attempt(uuid,uuid)'::regprocedure)")
  n=$(echo "$def" | grep -c "if deletion_requested(v_player) then raise exception 'account_closed'; end if;")
  [ "$n" = 2 ] || { echo "CONTROL norecheck: expected 2 closure checks, found $n"; exit 2; }
  echo "$def" | awk '/if deletion_requested\(v_player\)/ { if (++k == 2) next } { print }' | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL: start_payment_attempt without the recheck under the player lock"
fi
# CONTROL=nowstamp: attempts stamped with the transaction's start (now()) instead of the moment decided: L09b must FAIL
if [ "${CONTROL:-}" = nowstamp ]; then
  def=$($PSQL -At -d $DB -c "select pg_get_functiondef('public.start_payment_attempt(uuid,uuid)'::regprocedure)")
  echo "$def" | grep -q "b.hold_expires_at, clock_timestamp())" || { echo "CONTROL nowstamp: stamp not found"; exit 2; }
  echo "$def" | sed 's/b.hold_expires_at, clock_timestamp())/b.hold_expires_at, now())/' | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL: start_payment_attempt stamps attempts with now()"
fi
# CONTROL=refinal: a late success moves provider_final_at to its own time again: L09c must FAIL
if [ "${CONTROL:-}" = refinal ]; then
  def=$($PSQL -At -d $DB -c "select pg_get_functiondef('public.record_attempt_result(uuid,text,text,numeric,text)'::regprocedure)")
  echo "$def" | grep -q "provider_final_at = coalesce(provider_final_at, now())" || { echo "CONTROL refinal: not found"; exit 2; }
  echo "$def" | sed 's/provider_final_at = coalesce(provider_final_at, now())/provider_final_at = now()/' | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL: record_attempt_result overwrites provider_final_at on a late success"
fi
sudo -u postgres env SIMS="${SIMS:-6}" INJECT="${INJECT:-1}" LOG="${LOG:-}" PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" \
  DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/locks/lock_audit.mjs
