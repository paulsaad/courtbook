#!/usr/bin/env bash
# Stage attestation (format v2) and the stage record, on a THROWAWAY local PostgreSQL server (initdb in a temporary
# folder, 127.0.0.1 only, trust). Never staging or live. #412 brought forward onto the approved 0.9.0 baseline (15 Dec).
#   bash .github/tests/stage-attestation.sh            (needs PostgreSQL server binaries; not as root)
# Each case puts staging_meta.applied in the state a real run would leave, attests it with stage-attest.sh exactly as
# the workflow does, and checks a record against it with stage-record-verify.py.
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
rec() { printf '# test record\nstaging=%s\nstaging_attested_run_id=%s\nstaging_applied_sha256=%s\nlive=0093\n' "$1" "$2" "$3" > $T/rec.txt; }
# attest <out.json> [run id]: as the workflow runs it (REF from the endpoint step, the run's identity from GitHub)
attest() { REF=${AREF:-pwznauyioqykdwodwpvx} GITHUB_RUN_ID=${2:-7000001} GITHUB_RUN_NUMBER=${RUNNO:-500} GITHUB_RUN_ATTEMPT=1 \
  GITHUB_SHA=0000000000000000000000000000000000000000 ACTION=apply bash ${SCRIPT:-.github/scripts/stage-attest.sh} "$DB" "$1" > $T/attest.out 2>&1; echo $?; }
field() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2]))" "$1" "$2"; }
verify() { python3 -I .github/scripts/stage-record-verify.py $T/rec.txt --anchor "${ANCHOR:-$T/anchor.json}" --latest "${LATEST:-$T/latest.json}" ${NOW:+--now "$NOW"} > $T/verify.out 2>&1; echo "$? $(cut -d: -f1 $T/verify.out | head -1)"; }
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

# --- the record against the database
M135=$(field $T/anchor.json applied_sha256)
cp $T/anchor.json $T/latest.json; rec 0135 7000001 "$M135"
chk "R1 record 0135 from run ID 7000001's attestation, nothing changed since: CONSISTENT" "$(verify)" "0 CONSISTENT"
upto 0134; attest $T/anchor134.json 7000002 >/dev/null; rec 0134 7000002 "$(field $T/anchor134.json applied_sha256)"
q "insert into staging_meta.applied (name, sha) values ('$(echo "$files" | grep '^0135_')', 'def5678')"; attest $T/latest.json 7000003 >/dev/null
chk "R2 a migration committed, then the run failed (its attestation still reads it): record 0134 is STALE (behind)" "$(ANCHOR=$T/anchor134.json verify)" "1 STALE (behind)"
rec 0135 7000001 "$M135"
upto 0132; q "insert into staging_meta.applied (name, sha) values ('$(echo "$files" | grep '^0133_')', 'abc1234')"; attest $T/latest.json 7000003 >/dev/null
chk "R3 a partial batch (0133 of 0133–0135 committed), recorded as 0135: STALE (ahead)" "$(verify)" "1 STALE (ahead)"
upto 0135; q "delete from staging_meta.applied where name like '0135_%'"; attest $T/latest.json 7000004 >/dev/null
chk "R4 a rollback that committed (0135's row gone): record 0135 is STALE (ahead)" "$(verify)" "1 STALE (ahead)"
upto 0135; q "delete from staging_meta.applied where name like '0129_%'"; attest $T/latest.json 7000005 >/dev/null
chk "R5 a gap below the stage (0129 undone out of order): UNKNOWN, never consistent" "$(verify) $(grep -c 'gaps=0129_' $T/attest.out)" "3 UNKNOWN 1"
upto 0135; q "insert into staging_meta.applied (name, sha) values ('0137_from_another_branch.sql', 'fff0000')"; attest $T/latest.json 7000006 >/dev/null
chk "R6 an applied migration this commit does not have: UNKNOWN" "$(verify)" "3 UNKNOWN"
upto 0135; q "update staging_meta.applied set sha = 'def5678' where name like '0130_%'"; attest $T/latest.json 7000007 >/dev/null
chk "R7 same stage, another applied set (0130 recorded from another commit): STALE (set)" "$(verify)" "1 STALE (set)"
upto 0135; attest $T/latest.json 7000008 >/dev/null
chk "R8 back to the recorded set, a later read-only run (stage_attest): CONSISTENT" "$(verify)" "0 CONSISTENT"
chk "R9 stale evidence: the latest attestation is 73 h old: UNKNOWN (run stage_attest)" "$(NOW=$(date -u -d '+73 hours' +%Y-%m-%dT%H:%M:%SZ) verify)" "3 UNKNOWN"
chk "R10 missing artifact: no attestation for the record's run ID (expired, deleted): UNKNOWN" "$(ANCHOR=$T/none.json verify)" "3 UNKNOWN"
chk "R11 incomplete history: no latest attestation: UNKNOWN" "$(LATEST=$T/none.json verify)" "3 UNKNOWN"
attest $T/failed.json 7000009 >/dev/null; python3 -c "import json,sys; a=json.load(open(sys.argv[1])); a.update(ok=False, reason='timeout'); json.dump(a, open(sys.argv[1], 'w'))" $T/failed.json
chk "R12 the latest attestation is a failed read (ok=false): UNKNOWN" "$(LATEST=$T/failed.json verify)" "3 UNKNOWN"
rec 0135 500 "$M135"
chk "R13 the record names the run NUMBER (#500) instead of the run ID: UNKNOWN (the anchor is run ID 7000001)" "$(verify)" "3 UNKNOWN"
rec 0135 7000001 "$M135"; AREF=lgujfbwunokobjxlvpuf attest $T/latest.json 7000010 >/dev/null
chk "R14 an attestation of another project (the live ref): UNKNOWN" "$(verify)" "3 UNKNOWN"
rec 0135 7000001 "$(printf '0%.0s' $(seq 64))"; attest $T/latest.json 7000011 >/dev/null
chk "R15 a record whose applied set is not what its own run attested: STALE" "$(verify)" "1 STALE"
printf 'staging=0135\nlive=0093\n' > $T/rec.txt
chk "R16 a record with only staging= (today's format): UNKNOWN (cannot be checked)" "$(verify)" "3 UNKNOWN"
rec 0135 7000001 "$M135"; cp $T/anchor.json $T/older.json; attest $T/anchor.json 7000001 >/dev/null; M=$(field $T/anchor.json applied_sha256)
python3 -c "import json,sys; a=json.load(open(sys.argv[1])); a['read_at']='2000-01-01T00:00:00Z'; json.dump(a, open(sys.argv[2], 'w'))" $T/latest.json $T/old-latest.json
chk "R17 a 'latest' attestation older than the record's own: UNKNOWN (the history reader chose wrongly)" "$(LATEST=$T/old-latest.json verify)" "3 UNKNOWN"
python3 -c "import json,sys; a=json.load(open(sys.argv[1])); a['v']=1; json.dump(a, open(sys.argv[1], 'w'))" $T/older.json
chk "R18 a format-1 attestation (#412's draft): UNKNOWN" "$(ANCHOR=$T/older.json verify)" "3 UNKNOWN"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "STAGE ATTESTATION: PASS" || echo "STAGE ATTESTATION: FAIL"
[ $fails = 0 ]
