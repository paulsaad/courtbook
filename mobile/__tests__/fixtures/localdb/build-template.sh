#!/usr/bin/env bash
# The template database the mobile localdb suites copy (Paul 16 Dec: they RUN in CI, never skipped): the 0.9.0 s8 stage
# (migrations 0001–0149) + the demo seed + Main's synthetic club090 fixture, exactly what the suites were written
# against. Each suite copies it and applies s9 (0150–0153) itself, from this tree. The schema is proven to be s8's
# reviewed fingerprint before any test runs. LOCAL or CI only; refuses any name but club090*/aux*.
#   PSQL="sudo -u postgres psql" bash mobile/__tests__/fixtures/localdb/build-template.sh club090_aux
set -euo pipefail
cd "$(dirname "$0")/../../../.."
PSQL=${PSQL:-psql}; DB=${1:-club090_aux}
case "$DB" in club090*|aux*) ;; *) echo "refusing: $DB"; exit 2;; esac
S8=ae0d9b0491245be5e59a8613edd449c6   # s8 after the local build (requirements' earlier reviewed schema; Main's s8 manifest)
q() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
q -d $DB -f supabase/tests/supabase_shim.sql >/dev/null 2>&1
q -d $DB -c "alter table auth.users add column if not exists email text" >/dev/null 2>&1
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); [[ "${n:0:4}" > "0149" ]] && continue
  q -d $DB -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; q -d $DB -1 -f "$f" 2>&1 | grep -m3 ERROR; exit 1; }
done
q -d $DB -f supabase/seed.sql >/dev/null 2>&1
q -d $DB -c "update clubs set payment_mode = 'at_desk' where slug = 'batroun'" >/dev/null
q -d $DB -f supabase/tests/club090/fixture.sql > /tmp/$DB-fixture.log 2>&1 || { grep -m3 ERROR /tmp/$DB-fixture.log; exit 1; }
fp=$($PSQL -X -At -d $DB -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | sed -n 's/^schema //p' | awk '{print $1}')
[ "$fp" = "$S8" ] || { echo "template $DB: schema $fp, not s8 $S8"; exit 1; }
echo "template $DB: s8 schema $fp, $($PSQL -X -At -d $DB -c "select count(*) from bookings where club_id::text like 'c9000000-%'") fixture bookings"
