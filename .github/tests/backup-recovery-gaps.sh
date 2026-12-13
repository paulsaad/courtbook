#!/usr/bin/env bash
# WS9 (13 Dec): the recovery path for a KEPT backup (.github/scripts/restore-kept-backup.sh), LOCALLY on a throwaway
# PostgreSQL server with a synthetic encrypted backup made exactly as the workflow makes one (tar, gpg AES256). Covers
# what the workflow's own verified restore cannot: a damaged download, a wrong key, a wrong or non-empty target, an
# interrupted restore, a failing restore, a repeated restore. Never touches live or staging.
#   bash .github/tests/backup-recovery-gaps.sh
set -u
cd "$(dirname "$0")/../.."
FAILS=0; N=0
ok() { N=$((N+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); sed 's/^/        | /' "$T/out" 2>/dev/null | tail -3; fi; }
BIN=${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}
[ -x "$BIN/initdb" ] || { echo "needs PostgreSQL server binaries (set PG_BIN)"; exit 2; }
T=$(mktemp -d); PORT=$((20000 + RANDOM % 20000)); export GNUPGHOME=$T/gnupg; mkdir -m 700 "$GNUPGHOME"
SU=; [ "$(id -u)" = 0 ] && { SU="sudo -u postgres"; chown postgres "$T"; }
trap '$SU "$BIN/pg_ctl" -D "$T/data" -m immediate stop >/dev/null 2>&1; rm -rf "$T"' EXIT
$SU "$BIN/initdb" -D "$T/data" -U postgres --auth=trust >/dev/null 2>&1 || { echo "initdb failed"; exit 2; }
printf "listen_addresses = '127.0.0.1'\nport = %s\nunix_socket_directories = '%s'\n" "$PORT" "$T" | $SU tee -a "$T/data/postgresql.conf" >/dev/null
$SU "$BIN/pg_ctl" -D "$T/data" -l "$T/log" -w start >/dev/null || { echo "server did not start"; exit 2; }
URL() { echo "postgresql://postgres@127.0.0.1:$PORT/$1"; }
sql() { psql "$(URL "$1")" -X -q -At -c "$2"; }
tables() { sql "$1" "select count(*) from pg_tables where schemaname = 'public'"; }
PASS=correct-horse-battery-staple-0123456789abcdef
R=$PWD/.github/scripts/restore-kept-backup.sh
restore() { BACKUP_PASSPHRASE_FD=4 bash "$R" "$1" "$2" "$3" 4< <(printf '%s' "${4:-$PASS}") > "$T/out" 2>&1; }

# --- a synthetic backup, shaped like the workflow's (roles, schema, data with COPY, security, counts)
mkdir -p "$T/src/backup"; cd "$T/src/backup"
echo "select 1;" > roles.sql
printf 'create table public.notes (id int primary key, body text not null);\n%s\n' "${SLOW:+select pg_sleep(4);}" > schema.sql
{ echo 'COPY "public"."notes" ("id", "body") FROM stdin;'; seq 1 1000 | sed 's/$/\tnote/'; echo '\.'; } > data.sql
echo "revoke all on public.notes from public;" > security.sql
echo "public.notes|1000" > counts.txt
cd "$T/src"; tar -cf b.tar backup
printf '%s' "$PASS" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o good.tar.gpg b.tar
SHA=$(sha256sum good.tar.gpg | cut -d' ' -f1)
cd - >/dev/null
for d in t1 t2 t3 t4 t5 t6 t7; do sql postgres "create database $d" >/dev/null; done

restore "$T/src/good.tar.gpg" "$SHA" "$(URL t1)"; rc=$?
ok "R1 the kept file, its recorded sha256, the right passphrase, an empty scratch database: restored, 1000 rows" "$([ $rc = 0 ] && [ "$(sql t1 'select count(*) from public.notes')" = 1000 ] && echo 0 || echo 1)"
head -c 2000 "$T/src/good.tar.gpg" > "$T/src/trunc.tar.gpg"
restore "$T/src/trunc.tar.gpg" "$SHA" "$(URL t2)"; rc=$?
ok "R2 an incomplete download (truncated): refused on the sha256, before decrypting; target untouched" "$([ $rc = 1 ] && grep -q "is not the recorded" "$T/out" && [ "$(tables t2)" = 0 ] && echo 0 || echo 1)"
restore "$T/src/trunc.tar.gpg" "$(sha256sum "$T/src/trunc.tar.gpg" | cut -d' ' -f1)" "$(URL t2)"; rc=$?
ok "R3 the truncated file with a matching (wrongly recorded) sha256: refused by decryption; target untouched" "$([ $rc = 1 ] && grep -q "decryption failed" "$T/out" && [ "$(tables t2)" = 0 ] && echo 0 || echo 1)"
cp "$T/src/good.tar.gpg" "$T/src/flip.tar.gpg"; sz=$(stat -c %s "$T/src/flip.tar.gpg")
printf '\xff' | dd of="$T/src/flip.tar.gpg" bs=1 seek=$((sz / 2)) conv=notrunc status=none
restore "$T/src/flip.tar.gpg" "$(sha256sum "$T/src/flip.tar.gpg" | cut -d' ' -f1)" "$(URL t2)"; rc=$?
ok "R4 one byte altered inside the file (sha256 recomputed to match): refused by the cipher's integrity check; target untouched" "$([ $rc = 1 ] && grep -q "decryption failed" "$T/out" && [ "$(tables t2)" = 0 ] && echo 0 || echo 1)"
restore "$T/src/good.tar.gpg" "$SHA" "$(URL t2)" "wrong-passphrase-0000000000000000000000"; rc=$?
ok "R5 the wrong passphrase: refused; target untouched" "$([ $rc = 1 ] && grep -q "decryption failed" "$T/out" && [ "$(tables t2)" = 0 ] && echo 0 || echo 1)"
restore "$T/src/good.tar.gpg" "$SHA" "$(URL t1)"; rc=$?
ok "R6 a repeated restore into the database restored in R1: refused (not empty); R1's data intact" "$([ $rc = 1 ] && grep -q "not empty" "$T/out" && [ "$(sql t1 'select count(*) from public.notes')" = 1000 ] && echo 0 || echo 1)"
restore "$T/src/good.tar.gpg" "$SHA" "postgresql://postgres.lgujfbwunokobjxlvpuf:x@aws-1-eu-central-1.pooler.supabase.com:5432/postgres"; rc1=$?
restore "$T/src/good.tar.gpg" "$SHA" "postgresql://postgres.pwznauyioqykdwodwpvx:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"; rc2=$?
ok "R7 live or staging as the target: refused before any connection" "$([ $rc1 = 1 ] && [ $rc2 = 1 ] && grep -q "Supabase project" "$T/out" && echo 0 || echo 1)"
# R8: a restore that fails part-way (a duplicate key in the data): rolled back as a whole
cd "$T/src"; rm -rf r8; mkdir r8; tar -C r8 -xf b.tar; sed -i '3s/^2\t/1\t/' r8/backup/data.sql; tar -C r8 -cf r8.tar backup
printf '%s' "$PASS" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o r8.tar.gpg r8.tar; cd - >/dev/null
restore "$T/src/r8.tar.gpg" "$(sha256sum "$T/src/r8.tar.gpg" | cut -d' ' -f1)" "$(URL t3)"; rc=$?
ok "R8 a restore that fails part-way (duplicate key in the data): rolled back, the target has no table" "$([ $rc = 2 ] && grep -q "rolled back" "$T/out" && [ "$(tables t3)" = 0 ] && echo 0 || echo 1)"
# R9: interrupted (the process killed while the schema is loading): nothing committed
cd "$T/src"; rm -rf r9; mkdir r9; tar -C r9 -xf b.tar; printf 'create table public.notes (id int primary key, body text not null);\nselect pg_sleep(6);\n' > r9/backup/schema.sql
tar -C r9 -cf r9.tar backup; printf '%s' "$PASS" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o r9.tar.gpg r9.tar; cd - >/dev/null
( restore "$T/src/r9.tar.gpg" "$(sha256sum "$T/src/r9.tar.gpg" | cut -d' ' -f1)" "$(URL t4)" ) & bg=$!
sleep 2.5; busy=$(sql postgres "select count(*) from pg_stat_activity where datname = 't4' and state = 'active'"); pkill -f "psql postgresql://postgres@127.0.0.1:$PORT/t4" ; wait $bg 2>/dev/null
sleep 1; sql postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname = 't4'" >/dev/null
ok "R9 a restore interrupted while it runs ($busy statement running when killed): nothing committed, the target has no table" "$([ "$busy" = 1 ] && [ "$(tables t4)" = 0 ] && echo 0 || echo 1)"
# R10: an archive missing a part (security.sql): refused before the restore
cd "$T/src"; rm -rf r10; mkdir r10; tar -C r10 -xf b.tar; rm r10/backup/security.sql; tar -C r10 -cf r10.tar backup
printf '%s' "$PASS" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o r10.tar.gpg r10.tar; cd - >/dev/null
restore "$T/src/r10.tar.gpg" "$(sha256sum "$T/src/r10.tar.gpg" | cut -d' ' -f1)" "$(URL t5)"; rc=$?
ok "R10 an archive without security.sql: refused before the restore" "$([ $rc = 1 ] && grep -q "security.sql is missing" "$T/out" && [ "$(tables t5)" = 0 ] && echo 0 || echo 1)"
ok "R11 the passphrase never appears in any output" "$(! grep -rq "$PASS" "$T/out" && echo 0 || echo 1)"
echo "BACKUP RECOVERY GAPS: $((N - FAILS)) of $N"
[ $FAILS = 0 ]
