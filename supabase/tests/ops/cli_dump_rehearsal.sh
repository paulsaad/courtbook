#!/usr/bin/env bash
# Staging backup #38 (18 Dec, run 50369923383) at 0159: "DIFFERENT: security function code, definer, search_path".
# Cause: `supabase db dump` (schema) deletes every line starting with "--" (EXTRA_SED=/^--/d, Supabase CLI 3.2.0
# pg-dump.env.ts) unless --keep-comments is given, also INSIDE function bodies; 0159's coach_client_link_code has two
# such comment lines, so the restored body lacked them. The other local rehearsals call pg_dump directly and never ran
# the CLI's pipeline. This one does. LOCAL ONLY: never staging.
#
# For each stage (0158, 0159, 0160, 0161; built from the s9 build like staging: pgcrypto in schema extensions) it dumps the schema with the
# CLI 3.2.0 script verbatim (fixtures/supabase-cli-3.2.0) in both modes, plus the data, restores into a fresh database
# and compares the workflow's own checks: every row of the "objects" block of .github/scripts/db-snapshot.sql, read from
# that file at run time (line 41, the function code check, included), and the per-object security detail.
#   D1 default mode (what backup #38 used): equal at 0158, DIFFERENT function code at 0159-0161  (the reproduction)
#   K1 --keep-comments mode (db-backup.yml from 18 Dec): equal at every stage, every check, and each restored function
#      body byte for byte the source's
#   PSQL="sudo -u postgres psql" bash supabase/tests/ops/cli_dump_rehearsal.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; PGU=${PGU:-sudo -u postgres}; FX=supabase/tests/ops/fixtures/supabase-cli-3.2.0; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d postgres -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; pass=0; fail=0
ok() { if [ "$2" = yes ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1 — got: ${3:-}"; fi; }
q() { $PSQL -X -At -q -d "$1" -v ON_ERROR_STOP=1 -c "$2"; }
# the workflow's own checks, taken from db-snapshot.sql at run time: its "objects" block, as one query
python3 - "$W/checks.sql" <<'PY'
import re, sys
s = open('.github/scripts/db-snapshot.sql').read()
a = s.index('objects(k, v) as ('); b = s.index('\nselect k, v from (', a)
body = s[a:b].rstrip().rstrip(',').rstrip()
assert body.endswith(')'), 'objects block not found'
open(sys.argv[1], 'w').write('set default_transaction_read_only = on;\n\\pset tuples_only on\n\\pset format unaligned\nwith ' + body + '\nselect k || \'|\' || v from objects order by k;\n')
PY
grep -q "security function code, definer, search_path" "$W/checks.sql" || { echo "SETUP: line 41's check not found"; exit 2; }
# the CLI's own lists (pg-dump.env.ts at v3.2.0): schemas a schema dump leaves out, and those a data dump leaves out
INTERNAL='information_schema|pg_*|_analytics|_realtime|_supavisor|auth|etl|extensions|pgbouncer|realtime|storage|supabase_functions|supabase_migrations|cron|dbdev|graphql|graphql_public|net|pgmq|pgsodium|pgsodium_masks|pgtle|repack|tiger|tiger_data|timescaledb_*|_timescaledb_*|topology|vault|staging_meta'
# the restore target: the platform as a fresh local Supabase has it (auth, extensions), public and our schemas empty
$PSQL -X -q -d postgres -c "drop database if exists cdr_base" -c "create database cdr_base template $SRC" >/dev/null 2>&1 || { echo "SETUP: cannot copy $SRC"; exit 2; }
q cdr_base "create schema if not exists extensions; alter extension pgcrypto set schema extensions; drop schema public cascade; create schema public; drop schema if exists staging_meta cascade" >/dev/null 2>&1
build() {  # $1 db, $2 last migration
  $PSQL -X -q -d postgres -c "drop database if exists $1" -c "create database $1 template $SRC" >/dev/null 2>&1 || { echo "SETUP: cannot copy $SRC"; exit 2; }
  q $1 "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
  for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[01]_*.sql; do
    [ "$(basename "$f" | cut -c1-4)" \> "$2" ] && break
    $PSQL -X -q -d $1 -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$W/err" || { echo "SETUP: $f"; grep -m2 ERROR "$W/err"; exit 2; }
  done
}
dump_restore() {  # $1 source db, $2 target db, $3 mode (default|keep)
  local extra=""; [ "$3" = default ] && extra='/^--/d'
  (cd "$W" && $PGU env PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres PGPASSWORD= PGDATABASE=$1 EXCLUDED_SCHEMAS="$INTERNAL" EXTRA_SED="$extra" \
     bash "$OLDPWD/$FX/dump_schema.sh" > "$W/schema-$3.sql") || { echo "SETUP: schema dump"; exit 2; }
  (cd "$W" && $PGU env PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres PGPASSWORD= PGDATABASE=$1 INCLUDED_SCHEMAS='public' EXCLUDED_SCHEMAS="$INTERNAL" \
     bash "$OLDPWD/$FX/dump_data.sh" > "$W/data-$3.sql") || { echo "SETUP: data dump"; exit 2; }
  # the workflow's last restore step: the source's exact permissions (db-security-restore.sql, run on the source)
  $PSQL -X -At -q -d $1 -f .github/scripts/db-security-restore.sql > "$W/security.sql" || { echo "SETUP: security.sql"; exit 2; }
  $PSQL -X -q -d postgres -c "drop database if exists $2" -c "create database $2 template cdr_base" >/dev/null 2>&1
  $PSQL -X -q -d $2 -v ON_ERROR_STOP=1 --single-transaction -f "$W/schema-$3.sql" -c 'SET session_replication_role = replica' -f "$W/data-$3.sql" \
     -c 'SET session_replication_role = origin' -f "$W/security.sql" >/dev/null 2>"$W/rerr" \
    || { echo "SETUP: restore ($3)"; grep -m3 ERROR "$W/rerr"; exit 2; }
}
checks() { $PSQL -X -At -q -d $1 -f "$W/checks.sql" | grep '|'; }
bodies() { q $1 "select p.oid::regprocedure::text || ' ' || md5(prosrc) from pg_proc p where pronamespace = 'public'::regnamespace order by 1"; }
for st in 0158 0159 0160 0161; do
  build cdr_src $st
  for mode in default keep; do
    dump_restore cdr_src cdr_dst $mode
    diffs=$(diff <(checks cdr_src) <(checks cdr_dst) | grep '^[<>]' | cut -c1-90 | paste -sd';' -)
    nsrc=$(checks cdr_src | wc -l)
    bd=$(diff <(bodies cdr_src) <(bodies cdr_dst) | grep -c '^<')
    if [ $mode = default ]; then
      if [ $st = 0158 ]; then ok "D1 $st default dump: all $nsrc checks equal (as backup #37)" "$( [ -z "$diffs" ] && echo yes)" "$diffs"
      else ok "D1 $st default dump: only the function code check differs ($bd body changed: 0159's column-0 comment lines deleted), as backup #38" \
        "$( echo "$diffs" | grep -q 'security function code' && [ "$(echo "$diffs" | tr ';' '\n' | grep -vc 'security function code')" = 0 ] && [ "$bd" = 1 ] && echo yes)" "$diffs | bodies $bd"; fi
    else
      ok "K1 $st --keep-comments dump: all $nsrc checks equal and every function body byte for byte" "$( [ -z "$diffs" ] && [ "$bd" = 0 ] && echo yes)" "$diffs | bodies $bd"
    fi
  done
done
$PSQL -X -q -d postgres -c "drop database if exists cdr_src" -c "drop database if exists cdr_dst" -c "drop database if exists cdr_base" >/dev/null 2>&1; rm -rf "$W"
echo "summary: $pass PASS, $fail FAIL"; [ $fail = 0 ] && echo "CLI DUMP REHEARSAL: PASS" || echo "CLI DUMP REHEARSAL: FAIL"; exit $fail
