#!/usr/bin/env bash
# LOCAL backup and restore rehearsal (campaign WS9). No remote backup is read or restored: the source is a synthetic
# 'busy' database (WS5) on this machine, dumped with pg_dump (custom format) and restored with pg_restore into a new
# database, then compared object by object and row by row.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/ops/backup_restore.sh
#   CONTROL=nodata   restore the schema only: R4, R5 and R9 must FAIL (the comparison sees missing data)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=courtbook_bk_src; DST=courtbook_bk_restored; status=0
PGU=${PGUSER_CMD:-sudo -u postgres}
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
PSQL="$PSQL" bash supabase/tools/synth/generate.sh busy $SRC 42 "$(date -u -d '+2 days' +%F)" >/dev/null 2>&1 || { echo "synthetic data failed"; exit 2; }
[ "${KEEP:-}" = 1 ] || trap '$PSQL -q -X -d postgres -c "drop database if exists $SRC" -c "drop database if exists $DST" >/dev/null 2>&1; rm -f /tmp/courtbook_bk.dump' EXIT
t0=$(date +%s.%N)
$PGU pg_dump -Fc -f /tmp/courtbook_bk.dump $SRC || { echo "pg_dump failed"; exit 2; }
t1=$(date +%s.%N)
$PSQL -q -X -d postgres -c "drop database if exists $DST" -c "create database $DST" >/dev/null
extra=""; [ "${CONTROL:-}" = nodata ] && extra="--schema-only" && echo "CONTROL nodata: schema only"
$PGU pg_restore --exit-on-error $extra -d $DST /tmp/courtbook_bk.dump 2>/tmp/courtbook_bk_restore.log || { tail -5 /tmp/courtbook_bk_restore.log; bad "R0 pg_restore failed"; exit 1; }
t2=$(date +%s.%N)
ok "R0 dumped $(du -h /tmp/courtbook_bk.dump | cut -f1) in $(printf '%.1f' "$(echo "$t1 - $t0" | bc)") s, restored in $(printf '%.1f' "$(echo "$t2 - $t1" | bc)") s, no error"
same() {   # name, query run on both
  local a b; a=$($PSQL -X -q -At -d $SRC -c "$2" 2>&1); b=$($PSQL -X -q -At -d $DST -c "$2" 2>&1)
  if [ "$a" = "$b" ] && [ -n "$a" ]; then ok "$1"; else bad "$1" "$(diff <(echo "$a") <(echo "$b") | head -6)"; fi
}
fp() { $PSQL -X -q -At -d "$1" -f supabase/tests/schema_fingerprint.sql 2>&1; }
d=$(diff <(fp $SRC) <(fp $DST) | head -6)
[ -z "$d" ] && ok "R1 schema identical: $(fp $SRC | wc -l) objects (functions, policies, columns, grants, constraints, triggers) by definition hash" || bad "R1 schema differs" "$d"
same "R2 row-level security on the same tables, forced on the same tables" "select string_agg(relname || ':' || relrowsecurity || relforcerowsecurity, ',' order by relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'"
# effective privileges (an explicit owner-only ACL and the default ACL are the same grant: pg_dump writes only the
# difference from the default, so the raw ACL text may differ while what anyone may do does not)
same "R3 grants identical in effect: tables, sequences, columns, functions, schemas (who may do what)" "select md5(string_agg(x, ',' order by x)) from (
  select c.relname || ':' || a.grantee::regrole || ':' || a.privilege_type x from pg_class c, aclexplode(coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's' else 'r' end, c.relowner))) a where c.relnamespace = 'public'::regnamespace
  union all select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.pronamespace = 'public'::regnamespace
  union all select t.attrelid::regclass || '.' || t.attname || ':' || a.grantee::regrole || ':' || a.privilege_type from pg_attribute t, aclexplode(t.attacl) a where t.attacl is not null and t.attrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
  union all select n.nspname || ':' || case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a where n.nspname in ('public', 'auth')) y"
same "R4 every table has the same rows (count and content hash, all public and auth tables)" "select string_agg(t || '=' || n || ':' || h, ',' order by t) from (
  select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text n,
         (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, ''|'' order by x::text), '''')) h from %s x', c.oid::regclass), false, true, '')))[1]::text h
  from pg_class c where c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace)) z"
same "R5 the generator's checksum (clubs … notifications) is the same" "$(cat supabase/tools/synth/checksum.sql)"
f=$(PSQL="$PSQL" DB=$DST bash supabase/tools/finance_check.sh 2>&1 | tail -1)
same "R6 money: the same totals collected, owed back and refunded" "select disposition || ':' || count(*) || ':' || sum(amount) from fee_charges group by disposition order by 1"
[ "$f" = "finance check: 0 errors, 0 warnings" ] && ok "R6b the restored money passes the read-only finance check" || bad "R6b finance" "$f"
same "R7 migration state: the same markers (health 'newest applied' and 'no gap')" "\\i supabase/tools/health/health.sql" 2>/dev/null
same "R8 every constraint validated, every trigger in the same state" "select string_agg(conname || convalidated, ',' order by conrelid::regclass::text, conname) || '|' || (select string_agg(tgname || tgenabled, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal) from pg_constraint where connamespace = 'public'::regnamespace"
same "R9 sequences resume where they were" "select string_agg(schemaname || '.' || sequencename || '=' || coalesce(last_value, 0), ',' order by sequencename) from pg_sequences"
# behaviour after restore, not only definitions
dbl=$($PSQL -X -q -At -d $DST -c "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, created_by, price_usd, fee_usd) select club_id, court_id, start_at, end_at, 'confirmed', 'staff', 'restore test', created_by, 0, 0 from bookings where status = 'confirmed' and start_at > now() limit 1" 2>&1)
echo "$dbl" | grep -qE "no_double_booking|slot_taken|exclusion" && ok "R10 restored database still refuses a double booking (exclusion constraint live)" || bad "R10" "$dbl"
P=$($PSQL -X -q -At -d $DST -c "select player_id from bookings where player_id is not null group by player_id order by count(*) desc limit 1")
mine=$($PSQL -X -q -At -d $DST -c "begin; set local role authenticated; set local request.jwt.claim.sub = '$P'; select count(*) || '/' || count(*) filter (where player_id = '$P') from bookings; rollback;" | grep /)
anon=$($PSQL -X -q -At -d $DST -c "begin; set local role anon; select count(*) from payments; rollback;" 2>&1 | grep -v '^$' | tail -1)
[ "${mine%/*}" = "${mine#*/}" ] && [ "${mine%/*}" -gt 0 ] && { [ "$anon" = 0 ] || echo "$anon" | grep -q "permission denied"; } \
  && ok "R11 row-level security works after restore: a player reads only their own $mine bookings; a visitor reads no payment ($anon)" || bad "R11 RLS" "player $mine, anon $anon"
# 8 Dec: the source is built from courtbook_test, which carries whatever earlier suites left in it (in the full matrix, a
# notice another suite left pending, which becomes a 15-minute warning later). A restore must reproduce the source's
# health exactly, never add to it, and nothing may fail: R12 compares the two reports line by line.
hs=$(PSQL="$PSQL" DB=$SRC bash supabase/tools/health/health.sh 2>&1 | grep -E '^(WARN|FAIL|health:)')
hd=$(PSQL="$PSQL" DB=$DST bash supabase/tools/health/health.sh 2>&1 | grep -E '^(WARN|FAIL|health:)')
h=$(echo "$hd" | tail -1)
[ "$hd" = "$hs" ] && echo "$h" | grep -q "^health: 0 failing," && ok "R12 operational health on the restored database is the source's, nothing failing: $h" \
  || bad "R12" "source [$hs] restored [$hd]"
echo; [ $status = 0 ] && echo "BACKUP/RESTORE REHEARSAL: PASS" || echo "BACKUP/RESTORE REHEARSAL: FAIL"
exit $status
