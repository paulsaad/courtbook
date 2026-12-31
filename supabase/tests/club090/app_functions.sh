#!/usr/bin/env bash
# 0.9.0 review (11 Dec, item 1): every database function the native app calls (mobile/release/requirements.json
# backend.functions, generated from the app's source) exists in public and is executable by 'authenticated' on the
# given LOCAL database (default club090: run_all.sh's final stage, 0144 last). Exit 1 on any miss.
# A negative control removes the grant from one function in a throwaway copy and must fail.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/app_functions.sh [dbname]
set -euo pipefail
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=${1:-club090}
case "$DB" in club090*) ;; *) echo "refusing: $DB"; exit 2;; esac
# WS2 (14 Dec, rc1 run): the default was club090s8, a database built separately; run_all.sh tagged the result with the
# stage of club090, which this suite did not read. It now reads club090 (run_all's final stage, 0144 last) by default and
# names the schema it actually checked.
$PSQL -X -q -d "$DB" -c "select 1" >/dev/null 2>&1 || { echo "needs $DB (build.sh)"; exit 2; }
echo "app functions: database $DB, schema $($PSQL -X -At -d "$DB" -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep -m1 '^schema ' | cut -d' ' -f2)"
check() {
  python3 -c 'import json;print("\n".join(json.load(open("mobile/release/requirements.json"))["backend"]["functions"]))' |
  while read -r fn; do
    r=$($PSQL -X -At -d "$1" -c "select coalesce(bool_and(has_function_privilege('authenticated', p.oid, 'execute')), false)::text || ':' || count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '$fn'")
    case "$r" in true:[1-9]*) ;; *) echo "MISSING-OR-NOT-EXECUTABLE $fn ($r)";; esac
  done
}
n=$(python3 -c 'import json;print(len(json.load(open("mobile/release/requirements.json"))["backend"]["functions"]))')
bad=$(check "$DB")
if [ -n "$bad" ]; then echo "$bad"; echo "RESULT: FAIL ($DB)"; exit 1; fi
echo "app functions on $DB: $n of $n present and executable by authenticated"
# negative control: the same check on a copy with one grant revoked must report it
$PSQL -X -q -d postgres -c "drop database if exists club090_fnctl" -c "create database club090_fnctl template $DB" >/dev/null
$PSQL -X -q -d club090_fnctl -c "revoke execute on function public.record_reception_payment from authenticated, public" >/dev/null
ctl=$(check club090_fnctl)
$PSQL -X -q -d postgres -c "drop database club090_fnctl" >/dev/null
echo "$ctl" | grep -q "record_reception_payment" && echo "negative control: revoked grant detected" || { echo "negative control NOT detected"; exit 1; }
echo "RESULT: PASS"
