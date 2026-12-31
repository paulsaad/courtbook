#!/usr/bin/env bash
# Proves the backup workflow's restore precheck LOCALLY against a throwaway PostgreSQL server (initdb in a temporary
# folder, 127.0.0.1 only) with synthetic dumps. It runs .github/scripts/backup-restore-precheck.py and the workflow's
# own "Restore the dump into it" step (its local URL pointed at the throwaway server). Never touches live or staging.
# Needs PostgreSQL server binaries (initdb, pg_ctl).
#   bash .github/tests/backup-restore-precheck.sh
set -u
cd "$(dirname "$0")/../.."
FAILS=0
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
BIN=${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}
[ -x "$BIN/initdb" ] || { echo "needs PostgreSQL server binaries (set PG_BIN)"; exit 2; }
T=$(mktemp -d); PORT=$((20000 + RANDOM % 20000))
trap '"$BIN/pg_ctl" -D "$T/data" -m immediate stop >/dev/null 2>&1; rm -rf "$T"' EXIT
"$BIN/initdb" -D "$T/data" -U postgres --auth=trust >/dev/null 2>&1 || { echo "initdb failed"; exit 2; }
printf "listen_addresses = '127.0.0.1'\nport = %s\nunix_socket_directories = '%s'\n" "$PORT" "$T" >> "$T/data/postgresql.conf"
"$BIN/pg_ctl" -D "$T/data" -l "$T/log" -w start >/dev/null || { echo "server did not start"; exit 2; }
URL() { echo "postgresql://postgres@127.0.0.1:$PORT/$1"; }
sql() { psql "$(URL "$1")" -X -q -At -v ON_ERROR_STOP=1 -c "$2"; }
PRE=.github/scripts/backup-restore-precheck.py
SECRET="s3cr3t-value-7Q"   # a data value: must never appear in any output
RESTORE=$(python3 -c "import yaml; w=yaml.safe_load(open('.github/workflows/db-backup.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name','').startswith('Restore the dump into it')]; assert len(r)==1; print(r[0])")

# --- what the local Supabase services create (a stand-in for Auth v2.198.0 and Storage), as a template database
sql postgres "create database base"
sql base "create schema auth; create schema storage;
  create table auth.schema_migrations (version varchar(14) primary key); insert into auth.schema_migrations values ('20261020000000');
  create table auth.custom_oauth_providers (id uuid primary key, name text not null);
  create table storage.migrations (id int primary key, name text not null); insert into storage.migrations values (1, 'local-storage-latest')"
N=0
# a backup folder: roles.sql, schema.sql (public tables), data.sql (COPY blocks); $1 = auth columns written
backup() {
  N=$((N+1)); B="$T/b$N"; mkdir -p "$B"; sql postgres "create database c$N template base"
  echo "CREATE ROLE \"cb_role_$N\";" > "$B/roles.sql"
  printf 'SELECT pg_catalog.set_config(%s, %s, false);\nCREATE TABLE "public"."courts" ("id" integer PRIMARY KEY, "name" text NOT NULL, "club_id" integer);\nCREATE TABLE "public"."notes" ("id" integer, "body" text);\n' "'search_path'" "''" > "$B/schema.sql"
  {
    echo "SET session_replication_role = replica;"
    echo "COPY \"auth\".\"custom_oauth_providers\" ($1) FROM stdin;"
    [ "$1" = '"id", "name"' ] && printf '00000000-0000-0000-0000-000000000001\tgoogle-%s\n' "$SECRET" \
      || printf '00000000-0000-0000-0000-000000000001\tgoogle-%s\tclient_secret\t\\N\n' "$SECRET"
    echo '\.'
    echo 'COPY "public"."courts" ("id", "name", "club_id") FROM stdin;'
    printf '1\tCourt %s\t1\n' "$SECRET"
    echo '\.'
    echo 'COPY "public"."notes" ("id", "body") FROM stdin;'
    # a row value that looks exactly like a COPY line: read as data, never as a table
    printf '1\tCOPY "public"."ghost" ("%s") FROM stdin;\n' "$SECRET"
    echo '\.'
  } > "$B/data.sql"
  # by default the source is at the local platform versions (same ledgers); cases below move it ahead
  printf 'auth.schema_migrations latest|20261020000000\nauth.schema_migrations rows|1\nstorage.migrations latest|local-storage-latest\nstorage.migrations rows|1\n' > "$B/versions"
  : > "$B/security.sql"
}
run() { python3 -I "$PRE" "$B" "$(URL "c$N")" "$B/versions" > "$T/out" 2>&1; echo $?; }
for want in "cd /tmp/backup" "postgresql://postgres:postgres@127.0.0.1:54322/postgres" "/tmp/restore.log"; do
  case $RESTORE in *"$want"*) ;; *) echo "the restore step no longer contains: $want (update this test)"; exit 2;; esac
done
# the step's own script, pointed at the throwaway server and with its log in the test folder
restore() { local r=${RESTORE//postgresql:\/\/postgres:postgres@127.0.0.1:54322\/postgres/$(URL "c$N")}
  r=${r//\/tmp\/restore.log/$T/restore.log}; (bash -e -c "${r//cd \/tmp\/backup/cd $B}") > "$T/rout" 2>&1; echo $?; }
nosecret() { ! grep -q "$SECRET" "$T/out" "$T/rout" 2>/dev/null; }
: > "$T/rout"

# 1. the dump matches the local schemas: passes, the database is left untouched, and the real restore then succeeds
backup '"id", "name"'
rc=$(run); ok "a matching dump passes ($(tail -1 "$T/out" | cut -c1-60)…)" $([ "$rc" = 0 ] && grep -q "all 3 tables" "$T/out"; echo $?)
ok "the precheck rolled back roles.sql and schema.sql (no role, no public table left)" \
  $([ "$(sql "c$N" "select count(*) from pg_roles where rolname = 'cb_role_$N'")$(sql "c$N" "select count(*) from pg_tables where schemaname = 'public'")" = 00 ]; echo $?)
ok "the row value shaped like a COPY line was not read as a table" $(! grep -q ghost "$T/out"; echo $?)
rc=$(restore); ok "the workflow's own restore step then succeeds" $([ "$rc" = 0 ] && [ "$(sql "c$N" "select count(*) from public.notes")" = 1 ]; echo $?)
ok "no data value in any output" $(nosecret; echo $?)

# 2. run #15's case: the source's Auth (v2.199.0) wrote two columns the local Auth (v2.198.0) lacks
backup '"id", "name", "client_auth_method", "client_assertion_audience"'
sed -i 's/^auth.schema_migrations latest|.*/auth.schema_migrations latest|20261116120000/; s/^auth.schema_migrations rows|.*/auth.schema_migrations rows|2/' "$B/versions"
rc=$(run); ok "a newer source Auth is refused before the restore (exit 1)" $([ "$rc" = 1 ]; echo $?)
ok "it names the table and both missing columns" $(grep -q "auth.custom_oauth_providers: column(s) missing locally: client_auth_method, client_assertion_audience" "$T/out"; echo $?)
ok "it shows the Auth migration versions on both sides" $(grep -q "auth.schema_migrations latest: source 20261116120000, local 20261020000000" "$T/out"; echo $?)
ok "it says the gap is a Supabase platform version difference and how to pin" $(grep -q "Supabase-managed schema" "$T/out" && grep -q "gotrue-version\|<service>-version" "$T/out"; echo $?)
ok "only one table is reported" $(grep -q "(1 table(s))" "$T/out"; echo $?)
rc=$(restore); [ -n "${SHOW:-}" ] && cat "$T/out" "$T/rout"; ok "without the precheck the restore fails on that table (same diagnosis), values hidden" $([ "$rc" != 0 ] && grep -q 'does not exist' "$T/rout"; echo $?)
ok "no data value in any output" $(nosecret; echo $?)

# 3. once the local Auth matches (the pin), the same dump passes
backup '"id", "name", "client_auth_method", "client_assertion_audience"'
sql "c$N" "alter table auth.custom_oauth_providers add column client_auth_method text not null default 'client_secret', add column client_assertion_audience text"
sql "c$N" "insert into auth.schema_migrations values ('20261116120000')"
sed -i 's/^auth.schema_migrations latest|.*/auth.schema_migrations latest|20261116120000/; s/^auth.schema_migrations rows|.*/auth.schema_migrations rows|2/' "$B/versions"
rc=$(run); ok "with the local Auth at the source's version the dump passes" $([ "$rc" = 0 ]; echo $?)
rc=$(restore); ok "and the restore succeeds" $([ "$rc" = 0 ]; echo $?)

# 3b. rehearsal #16's case: every column is there, but the source's Storage ran one more migration (ledger 82 vs 81)
backup '"id", "name"'
sed -i 's/^storage.migrations latest|.*/storage.migrations latest|s3-multipart-uploads-parts-index/; s/^storage.migrations rows|.*/storage.migrations rows|2/' "$B/versions"
rc=$(run); ok "a newer source Storage (ledger ahead, no missing column) is refused before the restore (exit 1)" $([ "$rc" = 1 ]; echo $?)
ok "it names Storage and the pin to set" $(grep -q "migration ledgers differ): storage (pin supabase/.temp/storage-version)" "$T/out"; echo $?)
ok "it shows both Storage ledgers" $(grep -q "storage.migrations latest: source s3-multipart-uploads-parts-index, local local-storage-latest" "$T/out" && grep -q "storage.migrations rows: source 2, local 1" "$T/out"; echo $?)
ok "it does not blame Auth, whose ledger matches" $(! grep -q "auth (pin" "$T/out"; echo $?)
# with the local Storage at the source's version (the pin), the same dump passes
sql "c$N" "insert into storage.migrations values (2, 's3-multipart-uploads-parts-index')"
rc=$(run); ok "with the local Storage at the source's version the precheck passes" $([ "$rc" = 0 ] && grep -q "ledgers match the source" "$T/out"; echo $?)
# a source ledger that could not be read is informational, never a failure on its own
backup '"id", "name"'
printf 'auth.schema_migrations latest|unreadable\nauth.schema_migrations rows|unreadable\nstorage.migrations latest|unreadable\nstorage.migrations rows|unreadable\n' > "$B/versions"
rc=$(run); ok "an unreadable source ledger does not fail the precheck by itself (the final comparison still checks the rows)" $([ "$rc" = 0 ]; echo $?)
ok "but it never says the ledgers match: it says they were not fully compared and names what could not be read" $(grep -q "ledgers were NOT fully compared (could not read: auth.schema_migrations latest, auth.schema_migrations rows, storage.migrations latest, storage.migrations rows)" "$T/out" && ! grep -q "ledgers match the source" "$T/out"; echo $?)
# one value unreadable, the others equal: still not "match"
backup '"id", "name"'
sed -i 's/^storage.migrations rows|.*/storage.migrations rows|unreadable/' "$B/versions"
rc=$(run); ok "a single unreadable ledger value: passes, names only that value, does not claim a match" $([ "$rc" = 0 ] && grep -q "could not read: storage.migrations rows)" "$T/out" && ! grep -q "ledgers match the source" "$T/out"; echo $?)

# 4. a gap outside the managed schemas is reported as a dump mismatch, not a version difference
backup '"id", "name"'
sed -i 's/, "club_id" integer//' "$B/schema.sql"
rc=$(run); ok "a public column schema.sql lacks is refused (exit 1)" $([ "$rc" = 1 ] && grep -q "public.courts: column(s) missing locally: club_id" "$T/out"; echo $?)
ok "and called a dump mismatch, not a platform version" $(grep -q "outside the Supabase-managed schemas" "$T/out" && ! grep -q "Pin the local service" "$T/out"; echo $?)

# 5. a table schema.sql does not create at all
backup '"id", "name"'
sed -i '/"notes"/d' "$B/schema.sql"
rc=$(run); ok "a missing table is refused and named" $([ "$rc" = 1 ] && grep -q "public.notes: table missing locally" "$T/out"; echo $?)

# 6. schema.sql that cannot load: stops (exit 2) with quoted text hidden
backup '"id", "name"'
echo "SELECT 1/0 AS \"$SECRET\" WHERE '$SECRET' = '$SECRET';" >> "$B/schema.sql"
rc=$(run); ok "an unloadable schema.sql stops the check (exit 2)" $([ "$rc" = 2 ] && grep -q "could not be loaded" "$T/out"; echo $?)
ok "its error is shown with quoted text hidden" $(nosecret; echo $?)

# 7–9. a dump the check cannot read reliably stops it, never skips
backup '"id", "name"'
sed -i 's/^COPY "public"."courts" .*/COPY "public"."courts" ("id", "name", "club_id") FROM STDIN WITH (FORMAT csv);/' "$B/data.sql"
rc=$(run); ok "a COPY line in an unexpected form stops the check (exit 2)" $([ "$rc" = 2 ] && grep -q "unexpected form" "$T/out"; echo $?)
backup '"id", "name"'
head -n -1 "$B/data.sql" > "$B/d" && mv "$B/d" "$B/data.sql"
rc=$(run); ok "a truncated dump (no end of data) stops the check (exit 2)" $([ "$rc" = 2 ] && grep -q "truncated" "$T/out"; echo $?)
backup '"id", "name"'
echo "SET session_replication_role = replica;" > "$B/data.sql"
rc=$(run); ok "a dump with no COPY line stops the check (exit 2)" $([ "$rc" = 2 ] && grep -q "no COPY line" "$T/out"; echo $?)
ok "no data value in any output" $(nosecret; echo $?)

echo; [ "$FAILS" = 0 ] && echo "all restore precheck tests passed" || { echo "$FAILS failed"; exit 1; }
