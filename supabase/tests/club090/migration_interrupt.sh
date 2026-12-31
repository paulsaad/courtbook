#!/usr/bin/env bash
# Campaign IV, WS23: the 14 proposed migrations (0136–0149: the drafts in the reviewed order, promotion_manifest.sh)
# applied one by one to a database at 0135 + seed, each first INTERRUPTED and then applied for real. LOCAL ONLY.
# Interruption: the file runs in one transaction (as build.sh and the Supabase CLI apply a migration file), followed in
# that same transaction by a pause; the session is killed during the pause, i.e. after every statement of the file has
# run and before COMMIT, the latest point an interruption can hit. Then:
#   M<k>a the database is exactly as before the file (schema fingerprint: functions, tables, columns, constraints,
#         indexes, policies, triggers, grants; and the data of every table the drafts create or change)
#   M<k>b the file applied again (normally) succeeds
# and at the end:
#   Z1 the schema equals a build that was never interrupted (club090 without the fixture, same drafts)
#   Z2 no file of the 14 contains a statement that cannot run in a transaction (CONCURRENTLY, VACUUM, ALTER SYSTEM)
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/migration_interrupt.sh
#   CONTROL=commit  0146_club_customers given its own BEGIN/COMMIT (as 0144 had until Campaign IV) → M146a must FAIL
#                   (the file commits before the pause: an interruption there leaves it applied, outside its record)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_mig; R=club090_mig_ref
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
DRAFT_UNTIL=0139 FIXTURE=0 PSQL="$PSQL" bash supabase/tests/club090/build.sh $T >/dev/null || { echo "base build failed"; exit 2; }
DRAFT_0144=1 S9=1 FIXTURE=0 PSQL="$PSQL" bash supabase/tests/club090/build.sh $R >/dev/null || { echo "reference build failed"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" -c "drop database if exists $R" >/dev/null 2>&1' EXIT
FP="select md5(concat_ws('#',
  (select string_agg(p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(array_to_string(p.proacl, ','), ''), '|' order by p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(array_to_string(p.proacl, ','), '')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')),
  (select string_agg(c.relname::text || c.relkind::text || coalesce(array_to_string(c.relacl, ','), '') || c.relrowsecurity::text, '|' order by c.relname::text || c.relkind::text || coalesce(array_to_string(c.relacl, ','), '') || c.relrowsecurity::text) from pg_class c where c.relnamespace = 'public'::regnamespace),
  (select string_agg(c.relname::text || '.' || a.attname::text || format_type(a.atttypid, a.atttypmod) || a.attnotnull::text || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' order by c.relname::text || '.' || a.attname::text || format_type(a.atttypid, a.atttypmod) || a.attnotnull::text || coalesce(pg_get_expr(d.adbin, d.adrelid), ''))
     from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped),
  (select string_agg(conrelid::regclass::text || conname::text || pg_get_constraintdef(oid), '|' order by conrelid::regclass::text || conname::text || pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace),
  (select string_agg(indexrelid::regclass::text || pg_get_indexdef(indexrelid), '|' order by indexrelid::regclass::text || pg_get_indexdef(indexrelid)) from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace),
  (select string_agg(tablename::text || policyname::text || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text, '|' order by tablename::text || policyname::text || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text) from pg_policies where schemaname = 'public'),
  (select string_agg(tgrelid::regclass::text || tgname::text || tgenabled::text || tgfoid::regproc::text, '|' order by tgrelid::regclass::text || tgname::text || tgenabled::text || tgfoid::regproc::text) from pg_trigger where not tgisinternal and tgrelid::regclass::text not like 'pg_%'),
  (select string_agg(key || '=' || value, '|' order by key) from app_settings)))"
DATA="select md5(concat_ws('#', (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from bookings t), (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from clubs t),
  (select md5(coalesce(string_agg(t::text, ',' order by club_id, profile_id), '')) from club_staff t), (select count(*)::text from auth.users)))"
fp() { local v; v=$($PSQL -X -q -At -d $1 -c "$FP" 2>&1); [[ "$v" =~ ^[0-9a-f]{32}$ ]] || { echo "fingerprint failed on $1: $v" >&2; exit 3; }; echo "$v"; }
data() { local v; v=$($PSQL -X -q -At -d $1 -c "$DATA" 2>&1); [[ "$v" =~ ^[0-9a-f]{32}$ ]] || { echo "data fingerprint failed on $1: $v" >&2; exit 3; }; echo "$v"; }
fp $T >/dev/null; data $T >/dev/null
# on a mismatch, the parts that differ are printed (what the fingerprint covers, one line per object)
PARTS="select 'P '||p.oid::regprocedure||' '||md5(pg_get_functiondef(p.oid))||' '||coalesce(array_to_string(p.proacl, ','),'') from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind in ('f','p')
  union all select 'C '||relname::text||' '||relkind::text||coalesce(array_to_string(relacl, ','),'')||relrowsecurity::text from pg_class where relnamespace='public'::regnamespace
  union all select 'S '||key||'='||value from app_settings union all select 'T '||tgrelid::regclass::text||' '||tgname::text||' '||tgenabled::text from pg_trigger where not tgisinternal
  union all select 'O '||tablename::text||' '||policyname::text||' '||coalesce(qual,'') from pg_policies where schemaname='public'
  union all select 'K '||conrelid::regclass::text||' '||conname::text||' '||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace order by 1"
parts() { $PSQL -X -q -At -d $1 -c "$PARTS"; }
. supabase/tests/club090/draft_map.sh   # WS12: the reviewed order, as the numbered files staging applied
LIST=$(for d in $(grep -v '^#' supabase/tests/club090/stage_plan.txt | tail -1 | cut -d' ' -f2- | tr ' ' '\n' | grep -v 0144_) supabase/drafts/0144_internal_helper_grants.sql; do draft_file "$d" || exit 3; done)
# WS11/WS13 (16 Dec night): stage s9 too (0150-0153), each interrupted before its commit, as staging will apply them
LIST="$LIST $(ls supabase/migrations/015[0-3]_*.sql | tr '\n' ' ')"
chk "Z2 no statement that cannot run inside a transaction (CONCURRENTLY, VACUUM, ALTER SYSTEM, CREATE DATABASE)" \
  "$(grep -liE '^[^-]*\b(concurrently|vacuum|alter system|create database)\b' $LIST | tr '\n' ' ')" ""
k=136
for f in $LIST; do
  if [ "${CONTROL:-}" = commit ] && [ "$(basename "$f")" = 0146_club_customers.sql ]; then
    { echo "begin;"; cat "$f"; echo; echo "commit;"; } > /tmp/club090_mig_control.sql; f=/tmp/club090_mig_control.sql; NAMEF=0146_club_customers.sql
    mutate_note "commit: 0146 run with its own begin/commit inside the step's transaction" grep -qx 'commit;' /tmp/club090_mig_control.sql
  else NAMEF=$(basename "$f"); fi
  NEW=$(printf '%04d' $k)_$(echo "$NAMEF" | cut -c6-)
  B=$(fp $T); BD=$(data $T); parts $T > /tmp/club090_mig_before.txt
  # the file + a pause, in one transaction; killed during the pause
  ( $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -1 -f "$f" -c "select pg_sleep(60)" > /tmp/club090_mig_$k.log 2>&1 & )
  for i in $(seq 1 300); do
    [ "$($PSQL -X -q -At -d postgres -c "select count(*) from pg_stat_activity where datname = '$T' and query like '%pg_sleep(60)%' and pid <> pg_backend_pid()")" -ge 1 ] && break; sleep 0.2
  done
  KILLED=$($PSQL -X -q -At -d postgres -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = '$T' and query like '%pg_sleep(60)%' and pid <> pg_backend_pid()")
  sleep 0.5
  [ "$(fp $T)" = "$B" ] || { echo "     (M${k}a differences:)"; parts $T | diff /tmp/club090_mig_before.txt - | head -8 | cut -c1-200; }
  chk "M${k}a $NEW interrupted after its last statement, before COMMIT (session killed: $KILLED): schema and data exactly as before" "$(fp $T) $(data $T) $KILLED" "$B $BD 1"
  $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -1 -f "$f" >/tmp/club090_mig_$k.log 2>&1; RC=$?
  chk "M${k}b $NEW applied again: succeeds" "$RC" "0"
  k=$((k+1))
done
[ "$(fp $T)" = "$(fp $R)" ] || { echo "     (Z1 differences:)"; diff <(parts $R) <(parts $T) | head -8 | cut -c1-200; }
chk "Z1 after the 18 interrupted-then-applied files (0136-0153), the schema equals a build that was never interrupted" "$(fp $T)" "$(fp $R)"
echo; echo "$n checks, $fails failed"
mutation_required
[ $fails = 0 ] && echo "MIGRATION INTERRUPTION: PASS" || echo "MIGRATION INTERRUPTION: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
