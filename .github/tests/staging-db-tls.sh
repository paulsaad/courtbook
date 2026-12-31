#!/usr/bin/env bash
# Proves the staging-database job (staging-db.yml)'s TLS rules LOCALLY with real handshakes. It starts a throwaway PostgreSQL server
# (initdb in a temporary folder, 127.0.0.1 only) whose certificate is issued by a test CA for the name "localhost"
# only, then runs the workflow's own "Reviewed Supabase CA certificate" and "Connect (read only)" steps from
# .github/workflows/staging-db.yml with the job's TLS settings (PGSSLMODE=verify-full, PGSSLROOTCERT=<CA>).
# Never touches live or staging. Needs PostgreSQL server binaries (initdb, pg_ctl) and openssl.
#   bash .github/tests/staging-db-tls.sh
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD; FAILS=0
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
BIN=${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}
[ -x "$BIN/initdb" ] || { echo "needs PostgreSQL server binaries (set PG_BIN)"; exit 2; }
T=$(mktemp -d); PORT=$((20000 + RANDOM % 20000))
trap '"$BIN/pg_ctl" -D "$T/data" -m immediate stop >/dev/null 2>&1; rm -rf "$T"' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open('.github/workflows/staging-db.yml')); r=[s['run'] for s in w['jobs']['staging']['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1"; }
CONNECT=$(step "Connect (read only)"); CACHECK=$(step "Reviewed Supabase CA certificate")
# the job's own TLS mode, so a weaker setting in the workflow fails these handshakes too
MODE=$(python3 -c "import yaml; print(yaml.safe_load(open('.github/workflows/staging-db.yml'))['jobs']['staging']['env']['PGSSLMODE'])")
connect() { env -i PATH="$PATH" HOME="$T" PGCONNECT_TIMEOUT=5 "$@" bash -e -c "$CONNECT" 2>&1; }
cacheck() { (cd "$ROOT" && env -i PATH="$PATH" "$@" GITHUB_OUTPUT=/dev/null bash -e -c "$CACHECK") 2>&1; }
fp() { openssl x509 -in "$1" -noout -fingerprint -sha256 | sed 's/.*=//; s/://g' | tr 'A-F' 'a-f'; }

# --- a test CA, a rogue CA, a server certificate for "localhost" only, and a CA-less self-signed certificate
q() { openssl "$@" >/dev/null 2>&1 || { echo "openssl failed: $*"; exit 2; }; }
for ca in ca rogue; do
  q req -x509 -newkey rsa:2048 -nodes -keyout "$T/$ca.key" -out "$T/$ca.crt" -days 2 -subj "/CN=CourtBook rehearsal $ca CA" \
    -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"
done
q req -newkey rsa:2048 -nodes -keyout "$T/server.key" -out "$T/server.csr" -subj "/CN=localhost"
printf 'subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' > "$T/ext"
q x509 -req -in "$T/server.csr" -CA "$T/ca.crt" -CAkey "$T/ca.key" -CAcreateserial -out "$T/server.crt" -days 1 -extfile "$T/ext"
cat "$T/ca.crt" "$T/rogue.crt" > "$T/two.crt"
chmod 600 "$T/server.key"

# --- the throwaway server (TLS only, trust auth on 127.0.0.1: the test is about the server's identity)
"$BIN/initdb" -D "$T/data" -U postgres --auth=trust >/dev/null 2>&1 || { echo "initdb failed"; exit 2; }
cat >> "$T/data/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = $PORT
unix_socket_directories = '$T'
ssl = on
ssl_cert_file = '$T/server.crt'
ssl_key_file = '$T/server.key'
EOF
printf "local all postgres trust\nhostssl all all 127.0.0.1/32 trust\n" > "$T/data/pg_hba.conf"   # the socket only for setup
"$BIN/pg_ctl" -D "$T/data" -l "$T/log" -w start >/dev/null || { cat "$T/log"; exit 2; }
psql "host=$T port=$PORT user=postgres dbname=postgres sslmode=disable" -Xq -c \
  "create schema auth; create table auth.users (id int); create table public.clubs (active boolean, is_demo boolean); create role authenticated; create role anon; create role authenticator;" >/dev/null \
  || { echo "setup failed"; exit 2; }
DBL="postgresql://postgres@localhost:$PORT/postgres"
DBIP="postgresql://postgres@127.0.0.1:$PORT/postgres"
STAGINGFORM="postgresql://postgres.pwznauyioqykdwodwpvx:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"   # for backup-target.py only
echo "throwaway server on port $PORT; server certificate: CN=localhost, SAN localhost only, issued by the test CA"

# --- the CA check (the workflow's step, with the test CA's fingerprint in place of the pinned one)
out=$(cacheck CA_FILE="$T/ca.crt" EXPECTED_SHA256="$(fp "$T/ca.crt")"); ok "CA check: the reviewed CA with its fingerprint is accepted" $?
out=$(cacheck CA_FILE="$T/rogue.crt" EXPECTED_SHA256="$(fp "$T/ca.crt")"); [ $? != 0 ] && echo "$out" | grep -q "is not the reviewed CA"
ok "CA check: another CA (fingerprint differs) is refused" $?
out=$(cacheck CA_FILE="$T/server.crt" EXPECTED_SHA256="$(fp "$T/server.crt")"); [ $? != 0 ] && echo "$out" | grep -q "not a CA certificate"
ok "CA check: an individual server certificate is refused, even with its own fingerprint pinned" $?
out=$(cacheck CA_FILE="$T/two.crt" EXPECTED_SHA256="$(fp "$T/ca.crt")"); [ $? != 0 ] && echo "$out" | grep -q "exactly one certificate"
ok "CA check: a file with two certificates is refused" $?
out=$(cacheck CA_FILE="$T/missing.crt" EXPECTED_SHA256="$(fp "$T/ca.crt")"); [ $? != 0 ] && echo "$out" | grep -q "is missing"
ok "CA check: a missing file is refused" $?
out=$(cacheck CA_FILE="$T/ca.crt" EXPECTED_SHA256=""); [ $? != 0 ] && echo "$out" | grep -q "no reviewed CA fingerprint is pinned"
ok "CA check: no pinned fingerprint is refused" $?
echo "not a certificate" > "$T/junk.crt"; sed -i '1i -----BEGIN CERTIFICATE-----' "$T/junk.crt"
out=$(cacheck CA_FILE="$T/junk.crt" EXPECTED_SHA256="$(fp "$T/ca.crt")"); [ $? != 0 ]; ok "CA check: an unreadable file is refused" $?

# --- real handshakes through the workflow's connect step, with the job's TLS settings
out=$(connect DB="$DBL" PGSSLMODE="$MODE" PGSSLROOTCERT="$T/ca.crt"); [ $? = 0 ] && echo "$out" | grep -q "^TLS (verify-full): "
ok "verify-full, reviewed CA, matching host name: connected over verified TLS" $?
out=$(connect DB="$DBL" PGSSLMODE="$MODE" PGSSLROOTCERT="$T/rogue.crt"); [ $? != 0 ] && ! echo "$out" | grep -q "^TLS (verify-full): "
ok "verify-full, server certificate not issued by the trusted CA: refused" $?
out=$(connect DB="$DBIP" PGSSLMODE="$MODE" PGSSLROOTCERT="$T/ca.crt"); [ $? != 0 ] && ! echo "$out" | grep -q "^TLS (verify-full): "
ok "verify-full, trusted CA but host name not on the certificate (127.0.0.1): refused" $?
out=$(connect DB="$DBL" PGSSLMODE="$MODE" PGSSLROOTCERT="$T/missing.crt"); [ $? != 0 ]
ok "verify-full, trust file missing: refused" $?
out=$(connect DB="$DBL" PGSSLMODE="$MODE" PGSSLROOTCERT="$T/server.crt"); [ $? != 0 ]
ok "verify-full, the server's own certificate as trust root (not a CA): refused" $?
# why the first step (backup-target.py) refuses any sslmode in the string other than verify-full: a weaker one overrides the job setting.
# With a trust root set, libpq treats require like verify-ca: the CA is checked but the host name is NOT.
out=$(connect DB="$DBIP?sslmode=require" PGSSLMODE="$MODE" PGSSLROOTCERT="$T/ca.crt"); rc=$?
out2=$(SOURCE=staging URL="$STAGINGFORM?sslmode=require" python3 -I .github/scripts/backup-target.py); rc2=$?
[ $rc = 0 ] && [ $rc2 != 0 ] && echo "$out2" | grep -q "must be verify-full"
ok "sslmode=require in the string skips the host name check (connects to a name not on the certificate), so the first step (backup-target.py) refuses it" $?
out=$(connect DB="$DBIP?sslmode=verify-ca" PGSSLMODE="$MODE" PGSSLROOTCERT="$T/ca.crt"); rc=$?
out2=$(SOURCE=staging URL="$STAGINGFORM?sslmode=verify-ca" python3 -I .github/scripts/backup-target.py); rc2=$?
[ $rc = 0 ] && [ $rc2 != 0 ] && echo "$out2" | grep -q "must be verify-full"
ok "sslmode=verify-ca in the string: the same host name gap, also refused by the first step (backup-target.py)" $?

echo "$([ $FAILS = 0 ] && echo PASS || echo FAILED): $FAILS failure(s)"
[ $FAILS = 0 ]
