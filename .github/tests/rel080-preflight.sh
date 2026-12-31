#!/usr/bin/env bash
# Rehearsal of the read-only 0.8.0 staging preflight (.github/scripts/rel080-preflight.sh), LOCALLY: a scratch database
# built like staging at 0122 (every migration up to 0122, the seed, the staging marker, Paul's tester sign-in), the local
# stand-in for Supabase Auth's admin API, and test files for the backup proof. Never touches staging or GitHub.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> bash .github/tests/rel080-preflight.sh
set -u
cd "$(dirname "$0")/../.." || exit 2
S=courtbook_rel080_pre; PORT=54998; FAILS=0; n=0
TMP=$(mktemp -d)
cleanup() { [ -n "${MOCK:-}" ] && kill "$MOCK" 2>/dev/null; jobs -p | xargs -r kill 2>/dev/null; rm -rf "$TMP" "/tmp/fake-auth-$PORT.mode"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1; }
trap cleanup EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); sed 's/^/        | /' "$TMP/last.out" | tail -12; fi; }
q() { psql -X -At -d $S -c "$1" 2>&1; }
DBL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:5432/$S?sslmode=disable"
b64() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
KEY="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"pwznauyioqykdwodwpvx","role":"service_role"}').c2ln"
census() { psql -X -At -d $S -c "select string_agg(format('%s.%s=%s', schemaname, relname, n), ',' order by schemaname, relname) from (
  select schemaname, relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', schemaname, relname), false, true, '')))[1]::text::int n
    from pg_stat_user_tables where schemaname in ('public', 'auth', 'staging_meta')) t"; }

# a copy of what the preflight reads from the branch, so a file can be tampered with without touching the repository
W=$TMP/repo; mkdir -p "$W/.github" "$W/supabase"
cp -r .github/scripts "$W/.github/"; cp -r supabase/migrations supabase/staged supabase/live "$W/supabase/"

# ---- build: staging at 0122
psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null || exit 2
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
q "alter table auth.users add column email_confirmed_at timestamptz, add column created_at timestamptz default now(), add column encrypted_password text" >/dev/null
q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now())" >/dev/null
for f in supabase/migrations/*.sql; do
  b=$(basename "$f"); [ "$((10#${b:0:4}))" -gt 122 ] && continue
  psql -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$TMP/b.err" || { echo "SETUP build failed at $b: $(grep -m1 ERROR "$TMP/b.err")"; exit 2; }
  q "insert into staging_meta.applied (name, sha, applied_at) values ('$b', 'rehearsal', now() - interval '2 days')" >/dev/null
  [ "${b:0:4}" = 0077 ] && { psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2; }
done
q "insert into auth.users (id, email, email_confirmed_at, created_at) values ('33333333-2222-4333-8444-555555555555', 'paul.tester@courtbook.test', now(), '2020-01-01')" >/dev/null
node .github/tests/fake-auth-admin.mjs $PORT "$DBL" "$KEY" & MOCK=$!; sleep 1; : > "/tmp/fake-auth-$PORT.mode"

# backup proof test files: a kept staging backup, 1 h old
SHA=$(printf 'kept' | sha256sum | cut -d' ' -f1)
mkrun() {   # age in hours, branch, sha in the log
  local created; created=$(date -u -d "-$1 hours" +%Y-%m-%dT%H:%M:%SZ)
  printf '{"id": 1, "path": ".github/workflows/db-backup.yml", "event": "workflow_dispatch", "head_branch": "%s", "status": "completed", "conclusion": "success", "created_at": "%s"}' "$2" "$created" > "$TMP/run.json"
  printf 'RESTORE VERIFIED: every row count matches\nKept: courtbook-staging-20261208-2200.tar.gpg  sha256 %s\n' "$3" > "$TMP/run.log"
  printf '[{"name": "courtbook-staging-20261208-2200", "expired": false, "expires_at": "2027-01-07T22:00:00Z"}]' > "$TMP/art.json"
}
mkrun 1 int/pilot-26nov-staging "$SHA"
PROOF="--run-json $TMP/run.json --log $TMP/run.log --artifacts-json $TMP/art.json"
run() { env -u BACKUP_OK DB="${XDB:-$DBL}" STAGING_SUPABASE_URL=https://pwznauyioqykdwodwpvx.supabase.co STAGING_SERVICE_ROLE_KEY="$KEY" FX_REHEARSAL=1 \
          FX_API_BASE="http://127.0.0.1:$PORT" BACKUP_SHA256="${XSHA:-$SHA}" BACKUP_PROOF_ARGS="${XPROOF-$PROOF}" bash "$W/.github/scripts/rel080-preflight.sh" > "$TMP/last.out" 2>&1; cat "$TMP/last.out"; }
row() { grep -E "^$1 +$2 " "$TMP/last.out" >/dev/null; }   # row <ok|FAIL> <R#>

C0=$(census); M0=$(q "select count(*) from staging_meta.applied")
out=$(run); ok "P1 staging at 0122 with a kept backup: READY, 9 of 9 rows ok" "$(echo "$out" | grep -q "PREFLIGHT: READY (9 of 9)" && [ "$(grep -c '^ok ' "$TMP/last.out")" = 9 ]; echo $?)"
[ "$(census)" = "$C0" ]; ok "P2 the preflight changed nothing (every table's row count, the marker included)" $?
q "insert into staging_meta.applied (name, sha) values ('0123_booking_confirmations.sql', 'x')" >/dev/null
out=$(run); ok "P3 0123 already recorded as applied: R3 fails, NOT READY" "$(row FAIL R3 && echo "$out" | grep -q "NOT READY"; echo $?)"
q "delete from staging_meta.applied where name like '0123%'" >/dev/null
N121=$(q "select name from staging_meta.applied where name like '0121%'")
q "delete from staging_meta.applied where name like '0121%'" >/dev/null
out=$(run); ok "P4 an earlier migration (0121) not recorded: R3 fails" "$(row FAIL R3; echo $?)"
q "insert into staging_meta.applied (name, sha, applied_at) values ('$N121', 'rehearsal', now() - interval '2 days')" >/dev/null
printf '\n-- changed\n' >> "$W/supabase/migrations/0130_price_acceptance.sql"
out=$(run); ok "P5 one migration to apply differs from the register (0130 changed): R4 fails, naming it" "$(row FAIL R4 && echo "$out" | grep -q "0130_price_acceptance"; echo $?)"
cp supabase/migrations/0130_price_acceptance.sql "$W/supabase/migrations/"
cp "$W/supabase/migrations/0130_price_acceptance.sql" "$W/supabase/migrations/0131_extra.sql"
out=$(run); ok "P6 an extra file in the folder (0131): R4 fails" "$(row FAIL R4; echo $?)"
rm "$W/supabase/migrations/0131_extra.sql"
q "create table public.booking_confirmations (id int)" >/dev/null
out=$(run); ok "P7 something of 0123 already exists: 0123's own preflight stops (R5 fails)" "$(row FAIL R5; echo $?)"
q "drop table public.booking_confirmations" >/dev/null
( psql -X -q -d $S -c "begin" -c "lock table clubs in access exclusive mode" -c "select pg_sleep(25)" >/dev/null 2>&1 & )
sleep 1; ( psql -X -q -d $S -c "select count(*) from clubs" >/dev/null 2>&1 & ); sleep 1
out=$(run); ok "P8 a lock waited on: R6 fails" "$(row FAIL R6; echo $?)"
sleep 25
q "update auth.users set email = 'someone@courtbook.test' where id = '33333333-2222-4333-8444-555555555555'" >/dev/null
q "insert into auth.users (id, email, email_confirmed_at, created_at) values ('44444444-2222-4333-8444-555555555555', 'other@example.test', now(), '2019-01-01')" >/dev/null
out=$(run); ok "P9 Paul's staging sign-in missing: R7 fails" "$(row FAIL R7; echo $?)"
q "update auth.users set email = 'paul.tester@courtbook.test' where id = '33333333-2222-4333-8444-555555555555'" >/dev/null
out=$(XPROOF='' run); ok "P10 no backup named: R8 fails" "$(row FAIL R8 && echo "$out" | grep -q "no staging backup named"; echo $?)"
mkrun 13 int/pilot-26nov-staging "$SHA"; out=$(run); ok "P11 a backup 13 h old: R8 fails" "$(row FAIL R8 && echo "$out" | grep -q "13.0 h old"; echo $?)"
mkrun 1 int/pilot-26nov-staging "$SHA"; out=$(XSHA=$(printf 'other' | sha256sum | cut -d' ' -f1) run); ok "P12 the sha256 typed is not the kept file's: R8 fails" "$(row FAIL R8; echo $?)"
mkrun 1 feature/x "$SHA"; out=$(run); ok "P13 a backup run from an unreviewed branch: R8 fails" "$(row FAIL R8; echo $?)"
mkrun 1 int/pilot-26nov-staging "$SHA"; sed -i 's/courtbook-staging-/courtbook-live-/' "$TMP/run.log"; out=$(run); ok "P14 a live backup offered as the staging one: R8 fails" "$(row FAIL R8; echo $?)"
mkrun 1 int/pilot-26nov-staging "$SHA"; sed -i 's/"expired": false/"expired": true/' "$TMP/art.json"; out=$(run); ok "P15 the kept file has expired: R8 fails" "$(row FAIL R8; echo $?)"
mkrun 3 int/pilot-26nov-staging "$SHA"; q "update staging_meta.applied set applied_at = now() - interval '1 hour' where name like '0122%'" >/dev/null
out=$(run); ok "P16 a migration applied after the backup was taken: R8 fails" "$(row FAIL R8 && echo "$out" | grep -q "older than 1 migration"; echo $?)"
q "update staging_meta.applied set applied_at = now() - interval '2 days' where name like '0122%'" >/dev/null
printf 'other-project' > "/tmp/fake-auth-$PORT.mode"
out=$(run); ok "P17 the database and the API are different projects: R1 fails and the preflight stops" "$(row FAIL R1 && echo "$out" | grep -q "stopping"; echo $?)"
: > "/tmp/fake-auth-$PORT.mode"
out=$(run); ok "P18 back to READY after every condition is put back" "$(echo "$out" | grep -q "PREFLIGHT: READY (9 of 9)"; echo $?)"
# ---- read-only sessions without PGOPTIONS (9 Dec: Supabase's pooler ignores the 'options' startup parameter, so the
#      first staging run found the session writable and stopped at R2)
out=$(PGOPTIONS="-c default_transaction_read_only=off" run); ok "P20 a connection that arrives writable (as through the pooler): every session still made read only; READY" "$(echo "$out" | grep -q "PREFLIGHT: READY (9 of 9)" && row ok R2b; echo $?)"
out=$(FX_TEST_NO_RO_SET=1 run); ok "P21 a session left writable is caught: R2b fails (setting off, write not refused) and the preflight stops" "$(row FAIL R2b && echo "$out" | grep -q "transaction_read_only = off; write refused: no" && echo "$out" | grep -q stopping && ! row ok R3; echo $?)"
q "alter table staging_meta.applied rename to applied_x" >/dev/null
out=$(run); ok "P22 no staging marker: R2a fails on its own, saying which, and the preflight stops" "$(row FAIL R2a && echo "$out" | grep -q "staging_meta.applied does not exist" && ! row ok R2b; echo $?)"
q "alter table staging_meta.applied_x rename to applied" >/dev/null
[ "$(q "select count(*) from staging_meta.applied")" = "$M0" ] && [ "$(q "select count(*) from staging_meta.applied where name >= '0123'")" = 0 ]; ok "P19 nothing applied by any run (the marker holds exactly what it held)" $?
echo
if [ "$FAILS" = 0 ]; then echo "0.8.0 STAGING PREFLIGHT REHEARSAL: PASS ($n checks)"; else echo "0.8.0 STAGING PREFLIGHT REHEARSAL: FAIL ($FAILS of $n)"; exit 1; fi
