#!/usr/bin/env bash
# Stage attestation and the stage record (Paul, 10 Dec night): the database decides the stage, never a workflow's
# history. Local throwaway database only (PGHOST/PGUSER/PGPASSWORD or the local socket); never staging or live.
#   bash .github/tests/stage-attestation.sh
# Each scenario puts staging_meta.applied in the state a real run would leave, attests it with stage-attest.sh exactly
# as the workflow does, and checks the record against it with stage-record-verify.py.
set -u
cd "$(dirname "$0")/../.."
S=courtbook_stage_attest; T=$(mktemp -d); trap 'rm -rf "$T"; psql -X -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
psql -X -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null 2>&1 || { echo "needs a local PostgreSQL"; exit 2; }
DB="postgresql:///$S"; [ -n "${PGHOST:-}" ] && DB="postgresql://${PGUSER:-postgres}:${PGPASSWORD:-}@${PGHOST}:${PGPORT:-5432}/$S"
q() { psql -X -q -At -d $S -c "$1"; }
q "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)"
files=$(ls supabase/migrations/*.sql | xargs -n1 basename | sort)
upto() { q "delete from staging_meta.applied"; for f in $files; do [ "${f:0:4}" \> "$1" ] && break; echo "insert into staging_meta.applied (name, sha) values ('$f', 'abc1234');"; done | psql -X -q -d $S >/dev/null; }
rec() { printf '# test record\nstaging=%s\nlive=0093\n%s' "$1" "${2:-}" > $T/rec.txt; }
attest() { GITHUB_RUN_NUMBER=${RUN:-500} ACTION=${ACT:-apply} bash .github/scripts/stage-attest.sh "$DB" $T/a.json > $T/attest.out 2>&1; echo $?; }
verify() { python3 -I .github/scripts/stage-record-verify.py $T/rec.txt $T/a.json > $T/verify.out 2>&1; echo "$? $(cut -d: -f1 $T/verify.out | head -1)"; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); sed 's/^/        | /' $T/attest.out $T/verify.out 2>/dev/null | head -6; fi; }

upto 0135; rec 0135
chk "S1 every migration to 0135 applied, record 0135: attested 0135, contiguous; CONSISTENT" "$(attest) $(verify) $(grep -o 'staging=[0-9]*' $T/attest.out)" "0 0 CONSISTENT staging=0135"
chk "S1b the attestation's read was read only, and names the run" "$(python3 -c 'import json;a=json.load(open("'$T/a.json'"));print(a["run"], a["applied_count"], len(a["applied_md5"]))')" "500 $(echo "$files" | awk '$0 <= "0136"' | grep -c .) 32"

upto 0134; rec 0134; attest >/dev/null; M134=$(python3 -c 'import json;print(json.load(open("'$T/a.json'"))["applied_md5"])')
# the apply of 0135 COMMITTED (recorded in its own transaction), then a later step of the run failed: the run is red,
# the record was not updated, the attestation (if: always()) reads the database
q "insert into staging_meta.applied (name, sha) values ('$(echo "$files" | grep '^0135_')', 'abc1234')"
chk "S2 a migration committed, then the workflow failed: the attestation shows 0135; the record 0134 is STALE (behind)" "$(RUN=501 attest) $(verify)" "0 1 STALE (behind)"

# a batch 0133 0134 0135: only 0133 committed before the failure; someone recorded the whole batch
upto 0132; q "insert into staging_meta.applied (name, sha) values ('$(echo "$files" | grep '^0133_')', 'abc1234')"; rec 0135
chk "S3 a partially applied batch, recorded as if complete: STALE (ahead) — the database is at 0133" "$(attest) $(verify) $(grep -o 'staging=[0-9]*' $T/attest.out)" "0 1 STALE (ahead) staging=0133"

# an undo of 0135 committed (its row deleted in the undo's own transaction)
upto 0135; q "delete from staging_meta.applied where name like '0135_%'"; rec 0135
chk "S4 a rollback that committed: the database is at 0134; the record 0135 is STALE (ahead)" "$(ACT=undo attest) $(verify)" "0 1 STALE (ahead)"
rec 0134
chk "S4b ...the record put back to 0134: CONSISTENT" "$(verify)" "0 CONSISTENT"

# a rollback out of order (0129 undone while 0130-0135 stay), or a skipped file: not a clean stage
upto 0135; q "delete from staging_meta.applied where name like '0129_%'"; rec 0135
chk "S5 a gap below the stage (0129 not applied): UNKNOWN, never consistent" "$(attest) $(verify)" "0 3 UNKNOWN"
chk "S5b ...the attestation names the gap" "$(grep -c 'gaps=0129_' $T/attest.out)" "1"

upto 0135; q "insert into staging_meta.applied (name, sha) values ('0136_from_another_branch.sql', 'fff0000')"; rec 0136
chk "S6 a migration applied from another branch (no such file here): UNKNOWN" "$(attest) $(verify)" "0 3 UNKNOWN"

upto 0135; rec 0136
chk "S7 a stale record AHEAD of the database (0136 recorded, 0135 applied): STALE (ahead)" "$(attest) $(verify)" "0 1 STALE (ahead)"
rec 0122
chk "S7b a stale record BEHIND (candidate 9's 0122 against 0135): STALE (behind)" "$(verify)" "1 STALE (behind)"
attest >/dev/null; M135=$(python3 -c 'import json;print(json.load(open("'$T/a.json'"))["applied_md5"])')
rec 0135 "staging_applied_md5=$M135"
chk "S8 the record names the exact applied set: CONSISTENT" "$(verify)" "0 CONSISTENT"
q "update staging_meta.applied set sha = 'def5678' where name like '0130_%'"; attest >/dev/null
chk "S8b same stage but another applied set (0130 re-applied from another commit): STALE (set)" "$(verify)" "1 STALE (set)"

upto 0135; rec 0135 "staging_confirmed_run=400"
chk "S9 the record names an older run but nothing changed since: CONSISTENT, the run difference reported" "$(RUN=502 attest) $(verify) $(grep -c 'latest attestation is run 502' $T/verify.out)" "0 0 CONSISTENT 1"

# incomplete history: no attestation found for the latest run (the history reader passes nothing)
rm -f $T/a.json; echo '{}' > $T/a.json
chk "S10 no attestation (incomplete history): UNKNOWN" "$(verify)" "3 UNKNOWN"
echo 'not json' > $T/a.json
chk "S10b an unreadable attestation: UNKNOWN" "$(verify)" "3 UNKNOWN"

# the attestation never writes: a database where staging_meta.applied is missing is refused, and nothing is created
psql -X -q -d postgres -c "drop database if exists ${S}_x" -c "create database ${S}_x" >/dev/null
chk "S11 a database without staging_meta.applied (not staging): refused, and the attestation created nothing" \
  "$(bash .github/scripts/stage-attest.sh "${DB%/*}/${S}_x" $T/x.json >/dev/null 2>&1; echo $?) $(psql -X -q -At -d ${S}_x -c "select to_regclass('staging_meta.applied') is null")" "1 t"
psql -X -q -d postgres -c "drop database if exists ${S}_x" >/dev/null
chk "S11b the attestation's SQL holds no write (only reads inside a read-only transaction)" \
  "$(grep -iE '^\s*(insert|update|delete|create|alter|drop|grant|truncate)\b' .github/scripts/stage-attest.sh | grep -vc '^#')" "0"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "STAGE ATTESTATION: PASS" || echo "STAGE ATTESTATION: FAIL"
[ $fails = 0 ]
