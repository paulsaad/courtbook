#!/usr/bin/env bash
# F-BK1: the backup's data dump and its source fingerprint come from ONE snapshot, so writes during the backup cannot
# make them differ (staging backup run 23: the deletion worker's heartbeat). Throwaway local server, no secret, never
# staging or live. The dump runs the Supabase CLI 3.2.0's own recorded data-dump script (its --dry-run), with only
# --snapshot added.
#   K1 while a writer inserts every 20 ms, the fingerprint read at the snapshot equals the fingerprint of the restored dump
#   K2 control: the same fingerprint read without the snapshot, after the dump, differs (the writer really wrote)
#   K3 the session that holds the snapshot is read only and wrote nothing; closing it ends it
#   K4 the CLI's script is changed in exactly one place (pg_dump --snapshot '<id>'); its password never reaches the output
#   K5 refusals: a script of another shape, a dump without an open snapshot, a malformed snapshot id for ro-psql
set -uo pipefail
cd "$(dirname "$0")/../.."
BIN=${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}
[ -x "$BIN/initdb" ] || { echo "needs PostgreSQL server binaries (set PG_BIN)"; exit 2; }
T=$(mktemp -d); chmod 755 "$T"
AS=""; [ "$(id -u)" = 0 ] && { chown -R postgres "$T"; AS="sudo -u postgres"; }
WPID=""
trap '[ -n "$WPID" ] && kill $WPID 2>/dev/null; bash .github/scripts/backup-snapshot.sh close "$T/snap" >/dev/null 2>&1; $AS "$BIN/pg_ctl" -D "$T/data" -m immediate stop >/dev/null 2>&1; rm -rf "$T"' EXIT
$AS "$BIN/initdb" -D "$T/data" -U postgres --auth=trust >/dev/null 2>&1 || { echo "initdb failed"; exit 2; }
$AS "$BIN/pg_ctl" -D "$T/data" -o "-c listen_addresses='' -k $T -p 54378" -l "$T/log" -w start >/dev/null || { cat "$T/log"; exit 2; }
export PGHOST=$T PGPORT=54378 PGUSER=postgres
DB_URL="host=$T port=54378 user=postgres dbname=src"
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1 — wanted [$3], got [$2]"; fi; }
psql -X -q -d postgres -c "create database src" -c "create database copy" >/dev/null
psql -X -q -d src -c "create table public.courts (id int primary key, name text); insert into courts select g, 'court ' || g from generate_series(1, 50) g;
                      create table public.heartbeat (id bigserial primary key, at timestamptz default clock_timestamp())" >/dev/null
FP="select string_agg(t || '=' || n || '/' || h, ' ' order by t) from (
      select 'courts' t, (select count(*) from courts) n, (select md5(coalesce(string_agg(c::text, ',' order by id), '')) from courts c) h
      union all select 'heartbeat', (select count(*) from heartbeat), (select md5(coalesce(string_agg(x::text, ',' order by id), '')) from heartbeat x)) z"
# the writer: like the worker's heartbeat, a row every 20 ms for the whole test
( while :; do psql -X -q -d src -c "insert into heartbeat default values" >/dev/null 2>&1; sleep 0.02; done ) & WPID=$!
sleep 0.5
mkdir -p "$T/snap"; chmod 700 "$T/snap"
# the recorded CLI dry run, pointed at this server (its password line kept as recorded: REDACTED)
sed -e "s#^export PGHOST=.*#export PGHOST=\"$T\"#" -e 's#^export PGPORT=.*#export PGPORT="54378"#' -e 's#^export PGDATABASE=.*#export PGDATABASE="src"#' \
  .github/tests/fixtures/supabase-3.2.0-data-dryrun.txt > "$T/dryrun.txt"

ID=$(DB_URL=$DB_URL bash .github/scripts/backup-snapshot.sh open "$T/snap")
chk "K0 a snapshot is exported by an open read-only session" "$(echo "$ID" | grep -cE '^[0-9A-F]{8}-[0-9A-F]{8}-[0-9]+$')" "1"
F1=$(RO_SNAPSHOT=$ID .github/scripts/ro-psql "$DB_URL" -At -c "$FP")
sleep 0.4                                    # the writer keeps writing between the fingerprint and the dump
out=$(DRYRUN_FILE="$T/dryrun.txt" bash .github/scripts/backup-snapshot.sh dump "$T/snap" "$T/data.sql" 2>&1)
chk "K4 the dump ran (data at the snapshot)" "$(echo "$out" | grep -c "data dumped at snapshot $ID")" "1"
chk "K4 ...its output and the step's log never show the recorded password, and the script files are gone" \
  "$(grep -c REDACTED "$T/data.sql")/$(echo "$out" | grep -c REDACTED)/$(ls "$T/snap" | grep -cE 'dump-data.sh|dryrun')" "0/0/0"
sleep 0.4
F0=$(psql -X -At -d src -c "$FP")            # K2 control: read now, without the snapshot
chk "K3 the holder session wrote nothing and is read only" "$(psql -X -At -d src -c "select count(*) from pg_stat_activity where datname = 'src' and backend_xid is not null and state = 'idle in transaction'")" "0"
bash .github/scripts/backup-snapshot.sh close "$T/snap" >/dev/null
chk "K3 closing it ends the session" "$(psql -X -At -d src -c "select count(*) from pg_stat_activity where datname = 'src' and state like 'idle in transaction%'")" "0"
kill $WPID; WPID=""
# restore: the schema, then the data dump exactly as written (the restore step does the same with the CLI's files)
pg_dump --schema-only -d src | psql -X -q -d copy >/dev/null 2>&1
psql -X -q -d copy -v ON_ERROR_STOP=1 -f "$T/data.sql" >/dev/null 2>"$T/restore.err"
chk "K1 the restored dump loads" "$(grep -c ERROR "$T/restore.err")" "0"
F2=$(psql -X -At -d copy -c "$FP")
chk "K1 fingerprint at the snapshot = fingerprint of the restored dump, while a writer was writing" "$F1" "$F2"
[ "$F0" != "$F1" ] && same=differs || same=same
chk "K2 control: read without the snapshot after the dump, the same fingerprint differs (the writer wrote: $(echo "$F1" | grep -o 'heartbeat=[0-9]*') then $(echo "$F0" | grep -o 'heartbeat=[0-9]*'))" "$same" "differs"

# K5 refusals
mkdir -p "$T/snap2"; chmod 700 "$T/snap2"
r=$(DRYRUN_FILE="$T/dryrun.txt" bash .github/scripts/backup-snapshot.sh dump "$T/snap2" "$T/x.sql" 2>&1); rc=$?
chk "K5 a dump without an open snapshot is refused" "$rc $(echo "$r" | grep -c 'No open backup snapshot')" "1 1"
ID2=$(DB_URL=$DB_URL bash .github/scripts/backup-snapshot.sh open "$T/snap2")
awk '{print} /^pg_dump \\$/ {print "    --schema \"*\" \\"} ' "$T/dryrun.txt" | sed 's/^echo "RESET ALL;"$/pg_dump \\\n    --data-only \\\necho "RESET ALL;"/' > "$T/dryrun-odd.txt"
r=$(DRYRUN_FILE="$T/dryrun-odd.txt" bash .github/scripts/backup-snapshot.sh dump "$T/snap2" "$T/x.sql" 2>&1); rc=$?
chk "K5 a CLI script of another shape (two pg_dump commands) is refused, not edited" "$rc $(echo "$r" | grep -c 'not the expected shape')" "1 1"
bash .github/scripts/backup-snapshot.sh close "$T/snap2" >/dev/null
r=$(RO_SNAPSHOT="00000003-x; drop table courts" .github/scripts/ro-psql "$DB_URL" -At -c "select 1" 2>&1); rc=$?
chk "K5 ro-psql refuses a malformed snapshot id (nothing sent to the server)" "$rc $(echo "$r" | grep -c 'not a snapshot id') $(psql -X -At -d src -c "select to_regclass('courts') is not null")" "2 1 t"
r=$(RO_SNAPSHOT="$ID" .github/scripts/ro-psql "$DB_URL" -At -c "select 1" 2>&1); rc=$?
chk "K5 a snapshot whose session has ended cannot be read at (the server refuses)" "$([ $rc -ne 0 ] || echo "$r" | grep -qi 'invalid snapshot\|does not exist' && echo refused || echo "$rc $r")" "refused"

# S: the workflow uses it (static)
W=.github/workflows/db-backup.yml
chk "S1 db-backup.yml: the data dump goes through backup-snapshot.sh (no direct supabase data dump left)" \
  "$(grep -c 'backup-snapshot.sh dump' $W)/$(grep -c 'supabase db dump.*--data-only' $W)" "1/0"
chk "S2 db-backup.yml: the source fingerprint and security detail are read at that snapshot, then the session is closed" \
  "$(grep -c 'RO_SNAPSHOT=$BACKUP_SNAPSHOT .github/scripts/ro-psql' $W)/$(grep -c 'backup-snapshot.sh close' $W)" "2/2"
chk "S3 F-BK2: run-name says the source and what is kept; the first step says it again" \
  "$(grep -c '^run-name: "Backup' $W)/$(grep -c 'Keeps: NOTHING' $W)" "1/1"

echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "BACKUP SNAPSHOT: PASS" || { echo "BACKUP SNAPSHOT: FAIL"; exit 1; }
