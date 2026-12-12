#!/usr/bin/env bash
# F-RO1: every "read only" database session of the workflows is read only by itself, not by PGOPTIONS (which the
# Supabase pooler ignores) nor by a session SET (which the pooler in transaction mode does not keep between statements).
# On a throwaway local server (initdb in a temporary folder, unix socket only), no secret, never staging or live:
#   T1  ro-psql: a write is refused in -c, -f and stdin (heredoc) sessions; nothing is committed
#   T2  ro-psql: the whole session is ONE transaction (now() stays the start time across statements), so a transaction
#       pooler keeps it on one connection; plain psql with a session SET (the old way) is not (control)
#   T3  ro-psql: read results are printed exactly as by plain psql (no BEGIN/SET/DO lines added)
#   T4  ro-psql: -X is ignored (it would skip the start-up file); no other start-up file is read
#   T5  ro-prove.sh: proves it on a normal server; fails on a session that is not read only (control)
#   T6  ro-psql: after a COMMIT the session default stays read only (direct connection); S2 keeps COMMIT out of the files
#   S1  static: no read-only step of live-db.yml / db-backup.yml / staging-db.yml relies on PGOPTIONS any more; each
#       uses ro-psql (or run-check.sh, which uses it) and proves it with ro-prove.sh first
#   S2  static: no check file those steps run ends the transaction itself (BEGIN/COMMIT/ROLLBACK/END/ABORT)
set -uo pipefail
cd "$(dirname "$0")/../.."
BIN=${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}
[ -x "$BIN/initdb" ] || { echo "needs PostgreSQL server binaries (set PG_BIN)"; exit 2; }
T=$(mktemp -d); chmod 755 "$T"
AS=""; [ "$(id -u)" = 0 ] && { chown -R postgres "$T"; AS="sudo -u postgres"; }   # initdb refuses root
trap '$AS "$BIN/pg_ctl" -D "$T/data" -m immediate stop >/dev/null 2>&1; rm -rf "$T"' EXIT
$AS "$BIN/initdb" -D "$T/data" -U postgres --auth=trust >/dev/null 2>&1 || { echo "initdb failed"; exit 2; }
$AS "$BIN/pg_ctl" -D "$T/data" -o "-c listen_addresses='' -k $T -p 54377" -l "$T/log" -w start >/dev/null || { cat "$T/log"; exit 2; }
DB="host=$T port=54377 user=postgres dbname=postgres"
RO=.github/scripts/ro-psql
n=0; f=0
ok() { n=$((n+1)); echo "ok   $1"; }
bad() { n=$((n+1)); f=$((f+1)); echo "FAIL $1${2:+ — $2}"; }
chk() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "wanted [$3], got [$2]"; fi; }
psql "$DB" -X -q -c "create table t (x int); insert into t values (1), (2)" >/dev/null

# T1
$RO "$DB" -c "insert into t values (3)" >/dev/null 2>"$T/e1"; r1=$?
echo "insert into t values (4);" > "$T/w.sql"; $RO "$DB" -v ON_ERROR_STOP=1 -f "$T/w.sql" >/dev/null 2>"$T/e2"; r2=$?
$RO "$DB" -v ON_ERROR_STOP=1 >/dev/null 2>"$T/e3" <<'SQL'
insert into t values (5);
SQL
r3=$?
chk "T1 a write is refused in a -c, a -f and a heredoc session" "$(grep -l 'read-only transaction' "$T"/e1 "$T"/e2 "$T"/e3 | wc -l) $r2 $r3" "3 3 3"
$RO "$DB" -c "create temp table tt (x int)" >/dev/null 2>&1
chk "T1 nothing was written by any of them" "$(psql "$DB" -X -At -c 'select count(*) from t')" "2"

# T2
same=$($RO "$DB" -At -c "select pg_sleep(0.05)" -c "select (now() < statement_timestamp())::text" | tail -1)
chk "T2 ro-psql: one transaction across statements (now() before the second statement started)" "$same" "true"
old=$(psql "$DB" -X -At -c "set default_transaction_read_only = on" -c "select pg_sleep(0.05)" -c "select (now() < statement_timestamp())::text" | tail -1)
chk "T2 control: the old session SET runs each statement as its own transaction" "$old" "false"
chk "T2 the session is repeatable read (one snapshot for every statement)" "$($RO "$DB" -At -c 'show transaction_isolation')" "repeatable read"

# T3
q="select x, x * 2 from t order by 1; select 'a|b', null::text;"
chk "T3 the same output as plain psql (-At -F '|')" "$($RO "$DB" -At -F '|' -c "$q" | md5sum)" "$(psql "$DB" -X -At -F '|' -c "$q" | md5sum)"
chk "T3 the same output as plain psql (aligned, from a file)" "$(echo "$q" > "$T/q.sql"; $RO "$DB" -f "$T/q.sql" | md5sum)" "$(psql "$DB" -X -f "$T/q.sql" | md5sum)"

# T4
mkdir -p "$T/home"; echo "set default_transaction_read_only = off;" > "$T/home/.psqlrc"
chk "T4 -X is ignored and a user start-up file is not read" "$(HOME=$T/home $RO "$DB" -X -At -c "show transaction_read_only")" "on"

# T5
out=$(bash .github/scripts/ro-prove.sh "$DB"); r=$?
chk "T5 ro-prove.sh proves it" "$r $(echo "$out" | grep -c 'read only: proven')" "0 1"
mkdir -p "$T/fake"; printf '#!/usr/bin/env bash\nexec psql -X "$@"\n' > "$T/fake/ro-psql"; cp .github/scripts/ro-prove.sh "$T/fake/"; chmod +x "$T/fake/"*
out=$(bash "$T/fake/ro-prove.sh" "$DB"); r=$?
chk "T5 control: a session that is not read only is refused by ro-prove.sh" "$r $(echo "$out" | grep -c 'NOT proven')" "1 1"

# T6
$RO "$DB" -c "commit" -c "insert into t values (9)" >/dev/null 2>&1
chk "T6 COMMIT then a write (direct connection): still refused (second belt; through a transaction pooler S2 is the guard)" "$(psql "$DB" -X -At -c 'select count(*) from t')" "2"

# P: through a TRANSACTION pooler (pgbouncer, pool_mode = transaction, startup "options" ignored, as Supavisor does).
# Proves on a real pooler what T1–T2 prove directly: the old belt fails there, ro-psql holds.
if PGB=$(command -v pgbouncer || ls /usr/sbin/pgbouncer 2>/dev/null); then
  mkdir -p "$T/pgb"; printf '"postgres" ""\n' > "$T/pgb/users.txt"
  cat > "$T/pgb/pgb.ini" <<INI
[databases]
postgres = host=$T port=54377 dbname=postgres
[pgbouncer]
listen_addr =
unix_socket_dir = $T/pgb
listen_port = 6432
auth_type = trust
auth_file = $T/pgb/users.txt
pool_mode = transaction
ignore_startup_parameters = options,extra_float_digits
default_pool_size = 3
logfile = $T/pgb/log
pidfile = $T/pgb/pid
INI
  [ -n "$AS" ] && chown -R postgres "$T/pgb"
  $AS "$PGB" -d "$T/pgb/pgb.ini" >/dev/null 2>&1; sleep 0.5
  P="host=$T/pgb port=6432 user=postgres dbname=postgres"
  if psql "$P" -X -At -c "select 1" >/dev/null 2>&1; then
    old=$(PGOPTIONS="-c default_transaction_read_only=on" psql "$P" -X -q -At -c "insert into t values (100) returning x" 2>&1 | tail -1)
    chk "P1 through the pooler the OLD belt fails: PGOPTIONS read-only is ignored and a write goes through" "$old" "100"
    psql "$P" -X -q -c "delete from t where x = 100" >/dev/null
    $RO "$P" -c "insert into t values (101)" >/dev/null 2>"$T/pe"; r=$?
    chk "P2 through the pooler ro-psql refuses the write" "$r $(grep -c 'read-only transaction' "$T/pe") $(psql "$P" -X -At -c 'select count(*) from t where x = 101')" "1 1 0"
    chk "P2 ...and its statements stay in one transaction on one server connection (pooler)" \
      "$($RO "$P" -At -c "select pg_backend_pid()" -c "select pg_sleep(0.05)" -c "select pg_backend_pid()::text || ' ' || (now() < statement_timestamp())::text" | sed -n '1p;3p' | awk 'NR==1{a=$1} NR==2{print ($1==a ? "same" : "moved") " " $2}')" "same true"
    out=$(bash .github/scripts/ro-prove.sh "$P"); r=$?
    chk "P3 ro-prove.sh proves it through the pooler" "$r $(echo "$out" | grep -c 'read only: proven')" "0 1"
    for i in 1 2 3; do $RO "$P" -At -c "select 1" >/dev/null; done
    chk "P4 nothing leaks to the next client on the same server connections: a plain session can still write after ro-psql sessions" \
      "$(psql "$P" -X -q -At -c "insert into t values (102) returning x" 2>&1 | tail -1)" "102"
    psql "$P" -X -q -c "delete from t where x = 102" >/dev/null
  else echo "SKIP P: pgbouncer did not start ($(tail -2 "$T/pgb/log" 2>/dev/null | tr '\n' ' '))"; f=$((f+1)); fi
  [ -f "$T/pgb/pid" ] && kill "$(cat "$T/pgb/pid")" 2>/dev/null
else
  echo "SKIP P: no pgbouncer on this machine (CI installs it)"
fi

# S1
for wf in .github/workflows/live-db.yml .github/workflows/db-backup.yml; do
  c=$(grep -c 'default_transaction_read_only' "$wf")
  chk "S1 $wf no longer relies on PGOPTIONS/default_transaction_read_only" "$c" "0"
done
chk "S1 staging-db.yml m3 read-only steps use ro-psql" "$(grep -cE 'PSQL_CMD=.github/scripts/ro-psql bash supabase/staging/m3_(test_games.sh accounts|moderator.sh check)' .github/workflows/staging-db.yml)" "2"
chk "S1 staging-db.yml no longer relies on PGOPTIONS or a session SET anywhere" "$(grep -c 'default_transaction_read_only' .github/workflows/staging-db.yml)" "0"
chk "S1 run-check.sh runs files through ro-psql" "$(grep -c 'ro-psql' .github/scripts/run-check.sh) $(grep -c 'set default_transaction_read_only' .github/scripts/run-check.sh)" "1 0"
chk "S1 live-db.yml proves read only before the first read" "$(grep -c 'ro-prove.sh "\$DB"' .github/workflows/live-db.yml)" "1"
chk "S1 db-backup.yml proves read only before the source fingerprint" "$(grep -c 'ro-prove.sh "\$DB_URL"' .github/workflows/db-backup.yml)" "1"
for s in supabase/staging/m3_test_games.sh supabase/staging/m3_moderator.sh; do
  chk "S1 $s q() takes PSQL_CMD" "$(grep -c '^q() { ${PSQL_CMD:-psql} ' "$s")" "1"
done
chk "S1 credential-check.py reads in an explicit read-only transaction (unchanged, already safe)" \
  "$(grep -c 'begin transaction read only' .github/scripts/credential-check.py)" "1"

# S2: the check files those steps run (live-steps.sh plans, fixed files in the workflows)
files=$(for s in $(bash .github/scripts/live-steps.sh --list); do bash .github/scripts/live-steps.sh "$s"; done 2>/dev/null \
  | grep -E '^(preflight|postcheck|requires): ' | grep -oE 'supabase/live/[^ ]+\.sql' ;
  printf '%s\n' supabase/live/live_snapshot.sql supabase/tests/schema_fingerprint_summary.sql supabase/live/m86_worker_check.sql \
    supabase/live/demo_switch_check.sql .github/scripts/db-snapshot.sql .github/scripts/db-security-detail.sql \
    .github/scripts/db-security-restore.sql supabase/live/launch1_preflight.sql supabase/live/0085_preflight.sql;
  # and every file a workflow gives ro-psql with -f
  grep -ohE 'ro-psql "\$DB(_URL)?"[^#]* -f [^ ]+' .github/workflows/*.yml | grep -oE ' -f [^ ]+$' | sed 's/^ -f //')
files=$(echo "$files" | sort -u)
missing=0; ends=""
for x in $files; do
  [ -f "$x" ] || { missing=$((missing+1)); continue; }
  # statements that end a transaction, outside comments (dollar-quoted bodies with BEGIN … END are plpgsql, not these)
  sed 's/--.*$//' "$x" | grep -qiE '^\s*(begin|commit|rollback|end|abort|start\s+transaction)\s*;' && ends="$ends $x"
done
chk "S2 every read-only check file exists ($(echo "$files" | wc -l) files)" "$missing" "0"
chk "S2 none of them ends the transaction itself" "${ends:-none}" "none"

echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "READ-ONLY SESSIONS: PASS" || { echo "READ-ONLY SESSIONS: FAIL"; exit 1; }
