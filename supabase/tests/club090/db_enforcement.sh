#!/usr/bin/env bash
# Review of #441 at 84c9c0d6: the database alone enforces every club permission (db_enforcement.py: every function
# an app user may call with a club's records, every readable table, and the P2 search functions as access changes).
# Scratch copy of club090. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/db_enforcement.sh
#   CONTROL=nogate   club_customers without its rank gate → A must FAIL (club_customers answered to outsiders)
#   CONTROL=openrls  club_ledger readable by any signed-in account → B must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_enforce
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
. supabase/tests/lib/mutate.sh
case "${CONTROL:-}" in
  nogate)  mutate_fn $T 'club_customers(uuid,text,int,int)' 'if not club_rank_at_least(p_club, 1) then raise exception' 'if false then raise exception' ;;
  openrls) mutate_sql $T openrls "alter table club_ledger disable row level security; grant select on club_ledger to authenticated" \
             "select not relrowsecurity and has_table_privilege('authenticated', 'club_ledger', 'select') from pg_class where oid = 'club_ledger'::regclass" ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
mutation_required
T=$T PSQL="$PSQL" python3 -I supabase/tests/club090/db_enforcement.py
