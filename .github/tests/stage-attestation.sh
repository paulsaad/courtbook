#!/usr/bin/env bash
# Stage attestation (format v2) and the stage record, on a THROWAWAY local PostgreSQL server (initdb in a temporary
# folder, 127.0.0.1 only, trust). Never staging or live. #412 brought forward onto the approved 0.9.0 baseline (15 Dec).
#   bash .github/tests/stage-attestation.sh            (needs PostgreSQL server binaries; not as root)
# Each case puts staging_meta.applied in the state a real run would leave and attests it with stage-attest.sh exactly
# as the workflow does. Whether a record and a build are proven by such an attestation is decided by the build gate
# (Aux's stage-attestation-check.mjs, its own tests); the whole path is rehearsed in staging-promotion-090.sh.
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD
BIN=${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -1)")}
[ -x "$BIN/initdb" ] || { echo "needs PostgreSQL server binaries (set PG_BIN)"; exit 2; }
T=$(mktemp -d); PORT=$((20000 + RANDOM % 20000))
trap '"$BIN/pg_ctl" -D "$T/data" -m immediate stop >/dev/null 2>&1; rm -rf "$T"' EXIT
"$BIN/initdb" -D "$T/data" -U postgres --auth=trust >/dev/null 2>&1 || { echo "initdb failed (not as root)"; exit 2; }
cat >> "$T/data/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = $PORT
unix_socket_directories = '$T'
log_statement = 'all'
log_line_prefix = 'PID=%p '
logging_collector = off
EOF
"$BIN/pg_ctl" -D "$T/data" -l "$T/log" -w start >/dev/null || { cat "$T/log"; exit 2; }
S=stage_attest; DB="postgresql://postgres@127.0.0.1:$PORT/$S?sslmode=disable"
psql -X -q "postgresql://postgres@127.0.0.1:$PORT/postgres?sslmode=disable" -c "create database $S" >/dev/null || exit 2
q() { psql -X -q -At "$DB" -c "$1"; }
q "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)"
files=$(ls supabase/migrations/*.sql | xargs -n1 basename | sort)
upto() { q "delete from staging_meta.applied"; for f in $files; do [ "${f:0:4}" \> "$1" ] && break; echo "insert into staging_meta.applied (name, sha) values ('$f', 'abc1234');"; done | psql -X -q "$DB" >/dev/null; }
# attest <out.json> [run id]: as the workflow runs it (REF from the endpoint step, the run's identity from GitHub)
attest() { REF=${AREF:-pwznauyioqykdwodwpvx} GITHUB_RUN_ID=${2:-7000001} GITHUB_RUN_NUMBER=${RUNNO:-500} GITHUB_RUN_ATTEMPT=1 \
  GITHUB_SHA=0000000000000000000000000000000000000000 ACTION=apply bash ${SCRIPT:-.github/scripts/stage-attest.sh} "$DB" "$1" > $T/attest.out 2>&1; echo $?; }
field() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2]))" "$1" "$2"; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: wanted [$3], got [$2]"; fails=$((fails+1)); sed 's/^/        | /' $T/attest.out $T/verify.out 2>/dev/null | head -6; fi; }

# --- the read itself
upto 0135
L0=$(wc -l < "$T/log")
chk "A1 attests 0135: ok, contiguous, stage 0135" "$(attest $T/anchor.json) $(field $T/anchor.json ok) $(field $T/anchor.json contiguous) $(field $T/anchor.json stage)" "0 True True 0135"
chk "A2 the read ran in a read-only, repeatable-read transaction (as the database reported inside it)" "$(field $T/anchor.json read_only) $(field $T/anchor.json isolation)" "on repeatable read"
# one session, one transaction: the server log of that session is BEGIN … read only; the clock read; the applied rows; COMMIT
sess=$(tail -n +$((L0 + 1)) "$T/log" | grep -E "PID=[0-9]+ LOG:  statement:" | sed -E 's/^PID=([0-9]+) LOG:  statement: (.*)$/\1|\2/')
pids=$(echo "$sess" | cut -d'|' -f1 | sort -u | grep -c .)
first=$(echo "$sess" | head -1 | cut -d'|' -f2-); last=$(echo "$sess" | tail -1 | cut -d'|' -f2-)
chk "A3 one session, one explicit read-only transaction: first statement BEGIN … READ ONLY, last COMMIT, the clock and the rows in between" \
  "$pids $(echo "$first" | grep -ci 'begin transaction isolation level repeatable read, read only') $(echo "$last" | grep -ci '^commit') $(tail -n +$((L0 + 1)) "$T/log" | grep -c "now() at time zone") $(echo "$sess" | grep -c 'from staging_meta.applied')" "1 1 1 1 1"
chk "A4 the run's identity is kept apart: run_id (API) and run_number (#N)" "$(attest $T/x.json 49509044596) $(field $T/x.json run_id) $(field $T/x.json run_number)" "0 49509044596 500"
sed 's/, read only;/;/' .github/scripts/stage-attest.sh > $T/no-ro.sh
chk "A5 control: the same script without READ ONLY is refused by its own check (ok=false, exit 1)" "$(SCRIPT=$T/no-ro.sh attest $T/x.json) $(field $T/x.json ok)" "1 False"
psql -X -q "postgresql://postgres@127.0.0.1:$PORT/postgres?sslmode=disable" -c "create database ${S}_x" >/dev/null 2>&1
chk "A6 a database without staging_meta.applied (not staging): ok=false, exit 1, and nothing was created there" \
  "$(DB="postgresql://postgres@127.0.0.1:$PORT/${S}_x?sslmode=disable" attest $T/x.json) $(field $T/x.json ok) $(psql -X -At "postgresql://postgres@127.0.0.1:$PORT/${S}_x?sslmode=disable" -c "select to_regclass('staging_meta.applied') is null")" "1 False t"
chk "A7 the script holds no writing statement" "$(grep -iE '^\s*(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b' .github/scripts/stage-attest.sh | grep -vc '^\s*#')" "0"

# --- what the attestation says about the database (the build gate, Aux's stage-attestation-check.mjs, decides on it)
upto 0135; attest $T/a.json 7000001 >/dev/null
chk "P1 the digest is recomputable from the pairs the artifact carries (sha256 of '<name>|<sha>' lines, C order)" "$(python3 - $T/a.json <<'PYC'
import hashlib, json, sys
a = json.load(open(sys.argv[1])); pairs = a["applied_pairs"]
ok = [n for n, _ in pairs] == a["applied"] == sorted(a["applied"], key=lambda x: x.encode()) and len(pairs) == a["applied_count"]
print(ok and hashlib.sha256("".join(f"{n}|{s}\n" for n, s in pairs).encode()).hexdigest() == a["applied_sha256"])
PYC
)" "True"
chk "P2 the artifact names the producer that ran: the blob ids of stage-attest.sh and staging-db.yml equal git's" \
  "$(python3 -c "import json,sys; p=json.load(open(sys.argv[1]))['producer']; print(p['.github/scripts/stage-attest.sh'], p['.github/workflows/staging-db.yml'])" $T/a.json)" \
  "$(git hash-object .github/scripts/stage-attest.sh) $(git hash-object .github/workflows/staging-db.yml)"
chk "P3 127 recorded at stage 0135 (0001-0135), contiguous, no unknown name" "$(field $T/a.json applied_count) $(field $T/a.json stage) $(field $T/a.json contiguous) $(field $T/a.json unknown_names)" "127 0135 True []"
upto 0134; q "insert into staging_meta.applied (name, sha) values ('$(echo "$files" | grep '^0135_')', 'def5678')"; attest $T/a.json 7000002 >/dev/null
chk "P4 a migration that committed before its run failed is in the attestation (0135, recorded from def5678)" "$(field $T/a.json stage) $(python3 -c "import json,sys; print(dict(json.load(open(sys.argv[1]))['applied_pairs'])['$(echo "$files" | grep '^0135_')'])" $T/a.json)" "0135 def5678"
upto 0132; q "insert into staging_meta.applied (name, sha) values ('$(echo "$files" | grep '^0133_')', 'abc1234')"; attest $T/a.json 7000003 >/dev/null
chk "P5 a partial batch (0133 of 0133-0135 committed): the attestation says 0133" "$(field $T/a.json stage) $(field $T/a.json applied_count)" "0133 125"
upto 0135; q "delete from staging_meta.applied where name like '0135_%'"; attest $T/a.json 7000004 >/dev/null
chk "P6 a rollback that committed (0135's row gone): 0134" "$(field $T/a.json stage)" "0134"
upto 0135; q "delete from staging_meta.applied where name like '0129_%'"; attest $T/a.json 7000005 >/dev/null
chk "P7 a gap below the stage (0129 undone out of order): contiguous false, the gap named" "$(field $T/a.json contiguous) $(grep -c 'gaps=0129_' $T/attest.out)" "False 1"
upto 0135; q "insert into staging_meta.applied (name, sha) values ('0137_from_another_branch.sql', 'fff0000')"; attest $T/a.json 7000006 >/dev/null
chk "P8 an applied migration this commit does not have: named in unknown_names" "$(field $T/a.json unknown_names)" "['0137_from_another_branch.sql']"
upto 0135; m1=$(attest $T/a.json 7000007 >/dev/null; field $T/a.json applied_sha256); q "update staging_meta.applied set sha = 'def5678' where name like '0130_%'"; attest $T/a.json 7000008 >/dev/null
chk "P9 same names, 0130 recorded from another commit: the digest changes (names alone would not show it)" "$([ "$m1" != "$(field $T/a.json applied_sha256)" ] && echo differs)" "differs"
chk "P10 the run's identity: run ID, run number and attempt kept apart" "$(field $T/a.json run_id) $(field $T/a.json run_number) $(field $T/a.json run_attempt)" "7000008 500 1"
AREF=lgujfbwunokobjxlvpuf attest $T/a.json 7000009 >/dev/null
chk "P11 the project ref is the one the endpoint step validated (REF), not guessed from the database" "$(field $T/a.json project_ref)" "lgujfbwunokobjxlvpuf"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "STAGE ATTESTATION: PASS" || echo "STAGE ATTESTATION: FAIL"
[ $fails = 0 ]
