#!/usr/bin/env bash
# Local cases for .github/scripts/db-url-check.py. Never touches staging or live.
# Part 1 checks the string rules (nothing connects). Part 2 runs the real check against a scratch local
# database through a psql wrapper that only redirects host/database to this machine, with a real
# password check by the local server. Every case also asserts the password and string are never printed.
#   sudo -u postgres bash .github/tests/db-url-check-cases.sh        (part 2 needs a local PostgreSQL)
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 2
CHECK=.github/scripts/db-url-check.py
REF=pwznauyioqykdwodwpvx; LIVE=lgujfbwunokobjxlvpuf
HOST=aws-0-eu-central-1.pooler.supabase.com
PW='Rh9-k2#q@w/x:z%Y'                                   # raw form (decoded)
PWENC=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$PW")
GOOD="postgresql://postgres.$REF:$PWENC@$HOST:5432/postgres"
# R1: fake password fragments that malformed strings below place in the user, host, port or database
# position; none may ever appear in the output or the step summary
FAKES=(S3cretPassw0rd Hostleak9 hostleak9 Tail7x 48213 DbLeak77pw LeakFromPsql42 NewlineSecret77 CarriageSecret88 MixedSecret99 LiteralSecret55)
pass=0; failn=0; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

# run_case <id> <label> <want PASS|FAIL> <expected text> <env name> <url> [extra env...]
run_case() {
  local id="$1" label="$2" want="$3" text="$4" envn="$5" url="$6"; shift 6
  local out rc sum="$T/summary"
  : > "$sum"
  out=$(env -i PATH="$PATH" HOME="$T" ENV_NAME="$envn" DB_URL="$url" GITHUB_STEP_SUMMARY="$sum" "$@" python3 -I "$CHECK" 2>&1); rc=$?
  local got=PASS; [ $rc -eq 0 ] || got=FAIL
  local why=""
  [ "$got" = "$want" ] || why="expected $want, got $got"
  [ -n "$why" ] || grep -qF -- "$text" <<<"$out" || why="missing text: $text"
  # nothing secret in output or summary, except the ::add-mask:: commands GitHub consumes (never shown)
  # a carriage return counts as a line break, as in GitHub's log: text after it on a mask line is shown
  local shown; shown=$(tr '\r' '\n' <<<"$out" | grep -v '^::add-mask::'; tr '\r' '\n' < "$sum")
  for s in "$PW" "$PWENC" "$url" "wrong-$PW" "${FAKES[@]}"; do
    [ -n "$why" ] || [ ${#s} -lt 5 ] || ! grep -qF -- "$s" <<<"$shown" || why="printed a secret"
  done
  if [ -z "$why" ]; then pass=$((pass+1)); echo "ok   $id $label"
  else failn=$((failn+1)); echo "FAIL $id $label — $why"; sed 's/^/     | /' <<<"$out"; fi
}

echo "— part 1: the string's form (no connection is attempted)"
NOPSQL=(PSQL=/bin/false)   # any attempt to connect would fail loudly with a different message
run_case V1  "empty"                        FAIL "is empty"              staging-db ""                                   "${NOPSQL[@]}"
run_case V2  "live ref anywhere"            FAIL "LIVE project ref"      staging-db "postgresql://postgres.$LIVE:$PWENC@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case V3  "direct connection host"       FAIL "Direct connection"     staging-db "postgresql://postgres:$PWENC@db.$REF.supabase.co:5432/postgres" "${NOPSQL[@]}"
run_case V4  "transaction pooler port"      FAIL "Transaction pooler"    staging-db "postgresql://postgres.$REF:$PWENC@$HOST:6543/postgres" "${NOPSQL[@]}"
run_case V5  "user without the project ref" FAIL "is not postgres.$REF"  staging-db "postgresql://postgres:$PWENC@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case V6  "placeholder password"         FAIL "placeholder"           staging-db "postgresql://postgres.$REF:[YOUR-PASSWORD]@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case V7  "no password"                  FAIL "no password"           staging-db "postgresql://postgres.$REF@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case V8  "other database name"          FAIL "is not postgres"       staging-db "postgresql://postgres.$REF:$PWENC@$HOST:5432/other" "${NOPSQL[@]}"
run_case V9  "extra parameters"             FAIL "extra parameters"      staging-db "$GOOD?options=-c%20x" "${NOPSQL[@]}"
run_case V10 "not a pooler host"            FAIL "not a Supabase Session pooler" staging-db "postgresql://postgres.$REF:$PWENC@evil.example.com:5432/postgres" "${NOPSQL[@]}"
run_case V11 "stray space / bad port"       FAIL "not a valid"           staging-db "postgresql://postgres.$REF:$PWENC@$HOST:54 32/postgres" "${NOPSQL[@]}"
run_case V12 "wrong scheme"                 FAIL "postgresql://"         staging-db "mysql://postgres.$REF:$PWENC@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case V13 "unknown environment name"     FAIL "environment must be"   live-backup "$GOOD"                             "${NOPSQL[@]}"

echo "— R1: a malformed string never echoes any part of itself (each case asserts no fake fragment is shown)"
run_case R1a "':' before the password missing"    FAIL "':' between user name and password is missing" staging-db "postgresql://postgres.$REF@S3cretPassw0rd@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case R1b "user name and password swapped"     FAIL "The user name is not postgres.$REF" staging-db "postgresql://S3cretPassw0rd:postgres.$REF@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case R1c "unencoded @ and / put password in host" FAIL "The host is not a Supabase Session pooler host" staging-db "postgresql://postgres.$REF:Pw1@Hostleak9/Tail7x@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case R1d "password digits in the port position" FAIL "The port is not the Session pooler port 5432" staging-db "postgresql://postgres.$REF:x@$HOST:48213/postgres" "${NOPSQL[@]}"
run_case R1e "password in the database position"   FAIL "The database name is not postgres" staging-db "postgresql://postgres.$REF:x@$HOST:5432/DbLeak77pw" "${NOPSQL[@]}"
run_case R1f "every refusal states the expected form" FAIL "Expected form: postgresql://postgres.$REF:<password>@" staging-db "postgresql://S3cretPassw0rd:postgres.$REF@$HOST:5432/postgres" "${NOPSQL[@]}"
# psql itself printing a fragment of the password: its message is withheld
printf '#!/bin/sh\necho "FATAL: unexpected LeakFromPsql42 $PGPASSWORD" >&2\nexit 2\n' > "$T/psql-noisy"; chmod +x "$T/psql-noisy"
run_case R1g "an unknown psql message is withheld"  FAIL "its message is not shown"         staging-db "postgresql://postgres.$REF:LeakFromPsql42$PWENC@$HOST:5432/postgres" PSQL="$T/psql-noisy"
run_case R1h "an unexpected error gives fixed text" FAIL "unexpected error in the check"    staging-db "$GOOD" PSQL=/nonexistent/psql
# R1-b: a control character in the decoded password would split the ::add-mask:: command
run_case R1i "encoded line feed %0A in the password" FAIL "contains a control character" staging-db "postgresql://postgres.$REF:abc%0ANewlineSecret77@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case R1j "encoded carriage return %0D"           FAIL "contains a control character" staging-db "postgresql://postgres.$REF:abc%0DCarriageSecret88@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case R1k "%0D%0A, tab %09 and DEL %7F"           FAIL "contains a control character" staging-db "postgresql://postgres.$REF:a%09b%7Fc%0D%0AMixedSecret99@$HOST:5432/postgres" "${NOPSQL[@]}"
run_case R1m "literal line break inside the password" FAIL "contains a control character" staging-db "$(printf 'postgresql://postgres.%s:abc\nLiteralSecret55@%s:5432/postgres' "$REF" "$HOST")" "${NOPSQL[@]}"
run_case R1n "literal tab inside the password"        FAIL "contains a control character" staging-db "$(printf 'postgresql://postgres.%s:abc\tLiteralSecret55@%s:5432/postgres' "$REF" "$HOST")" "${NOPSQL[@]}"
# refused before any mask command is emitted (so no mask command can be split)
cc_out=$(for s in "abc%0ANewlineSecret77" "abc%0DCarriageSecret88" "a%09b%7Fc%0D%0AMixedSecret99" "$(printf 'abc\nLiteralSecret55')"; do
  env -i PATH="$PATH" ENV_NAME=staging-db DB_URL="postgresql://postgres.$REF:$s@$HOST:5432/postgres" PSQL=/bin/false python3 -I "$CHECK" 2>&1; done)
if ! grep -q '::add-mask::' <<<"$cc_out"; then pass=$((pass+1)); echo "ok   R1l no mask command is emitted for a refused control character"
else failn=$((failn+1)); echo "FAIL R1l a mask command was emitted"; fi

if ! psql -d postgres -Atc 'select 1' >/dev/null 2>&1; then
  echo "— part 2 skipped: no local PostgreSQL for this user (run with sudo -u postgres)"
  echo "$pass passed, $failn failed"; [ "$failn" -eq 0 ]; exit
fi

echo "— part 2: the real check against scratch local databases"
U="postgres.$REF"
psql -q -d postgres <<SQL >/dev/null
drop database if exists dburl_staging; drop database if exists dburl_other; drop database if exists dburl_old;
drop role if exists "$U"; create role "$U" login password '$PW';
create database dburl_staging; create database dburl_other; create database dburl_old;
SQL
for db in dburl_staging dburl_old; do
  psql -q -d $db -c "create schema staging_meta; create table staging_meta.applied (name text primary key); grant usage on schema staging_meta to \"$U\"; grant select on staging_meta.applied to \"$U\";"
done
psql -q -d dburl_staging -c "insert into staging_meta.applied values ('0092_x.sql'), ('0093_y.sql')"
psql -q -d dburl_old     -c "insert into staging_meta.applied values ('0091_x.sql')"
# wrapper: same psql, same user and password from the check; only host and database redirected to this machine
for db in dburl_staging dburl_other dburl_old; do
  printf '#!/bin/sh\necho "$*" > %s/args; env | grep -c "^DB_URL=" > %s/dburl-in-child\nPGHOST=127.0.0.1 PGPORT=5432 PGDATABASE=%s PGSSLMODE=prefer exec psql "$@"\n' "$T" "$T" "$db" > "$T/psql-$db"; chmod +x "$T/psql-$db"
done
run_case C1 "right password, staging marker, 0093" PASS "opens the staging database, read-only" staging-db     "$GOOD" PSQL="$T/psql-dburl_staging"
run_case C2 "same, for staging-backup"            PASS "Newest migration recorded: 0093"       staging-backup "$GOOD" PSQL="$T/psql-dburl_staging"
run_case C3 "session is read-only"                PASS "Read-only session: on"                 staging-db     "$GOOD" PSQL="$T/psql-dburl_staging"
run_case C4 "wrong password"                      FAIL "refused the password"                  staging-db     "postgresql://postgres.$REF:wrong-$PWENC@$HOST:5432/postgres" PSQL="$T/psql-dburl_staging"
run_case C5 "a database without the marker"       FAIL "not the staging database"              staging-db     "$GOOD" PSQL="$T/psql-dburl_other"
run_case C6 "marker but older than 0093"          FAIL "expected 0093 or later"                staging-db     "$GOOD" PSQL="$T/psql-dburl_old"
run_case C7 "summary written for the run page"    PASS "-"                                     staging-db     "$GOOD" PSQL="$T/psql-dburl_staging"
grep -q "Database secret check: \`staging-db\` — PASS" "$T/summary" && { pass=$((pass+1)); echo "ok   C7b summary says PASS"; } || { failn=$((failn+1)); echo "FAIL C7b summary"; }
# the password is never on psql's command line, and the full string is not handed to psql at all
run_case C9 "one more run to inspect what psql received" PASS "PASS" staging-db "$GOOD" PSQL="$T/psql-dburl_staging"
if ! grep -qF -- "$PW" "$T/args" && ! grep -qF -- "$PWENC" "$T/args" && [ "$(cat "$T/dburl-in-child")" = 0 ]; then
  pass=$((pass+1)); echo "ok   C9b password not on the command line; DB_URL not passed to psql"
else failn=$((failn+1)); echo "FAIL C9b psql received the secret on its command line or environment"; fi
# the check must not have written anything: same rows before and after
n=$(psql -At -d dburl_staging -c "select count(*) from staging_meta.applied")
[ "$n" = 2 ] && { pass=$((pass+1)); echo "ok   C8 scratch staging unchanged after all runs"; } || { failn=$((failn+1)); echo "FAIL C8 rows changed: $n"; }
psql -q -d postgres -c "drop database dburl_staging" -c "drop database dburl_other" -c "drop database dburl_old" -c "drop role \"$U\"" >/dev/null

echo "$pass passed, $failn failed"
[ "$failn" -eq 0 ]
