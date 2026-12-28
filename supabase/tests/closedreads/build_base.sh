#!/usr/bin/env bash
# Builds cr_base for closed_reads.sh: the s9 template (club090) + 0154–0174 (staging's stage) + the ct-094 closed-test
# fixtures, as on staging, with the 14 fixture accounts created locally (no Auth service; ids as staging's). Local only.
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/build_base.sh   (needs club090: club090/build.sh S9=1)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; OUT=${B:-cr_base}; B=ct094_crbuild   # setup.sql runs only in a database named ct094*: built there, renamed at the end
$PSQL -X -q -d postgres -c "drop database if exists $B with (force)" -c "create database $B template club090" >/dev/null || { echo "no club090 (run S9=1 bash supabase/tests/club090/build.sh club090)"; exit 2; }
# staging's record of applied files (setup.sql reads it: it needs 0162)
$PSQL -X -q -d $B -v ON_ERROR_STOP=1 -c "create schema if not exists staging_meta; create table if not exists staging_meta.applied (name text primary key, applied_at timestamptz default now(), sha text)" >/dev/null || exit 2
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-4]_*.sql; do
  $PSQL -X -q -d $B -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/crb.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/crb.err; exit 2; }
  $PSQL -X -q -d $B -v ON_ERROR_STOP=1 -c "insert into staging_meta.applied (name) values ('$(basename "$f")') on conflict do nothing" >/dev/null || exit 2
done
R=(owner desk coach1 coach2 coach3 coach4 coach5 coach6 player1 player2 player3 player4 player5 player6); V=""
for i in "${!R[@]}"; do
  id=$(printf 'c0940000-0000-4000-8000-%012d' $((i + 1)))
  $PSQL -X -q -d $B -v ON_ERROR_STOP=1 -c "insert into auth.users (id, email) values ('$id', 'matchslot.contact+ct-${R[$i]}@gmail.com')" >/dev/null || exit 2
  V="$V -v ${R[$i]}=$id"
done
# shellcheck disable=SC2086
$PSQL -X -q -d $B $V -c "set courtbook.fixture_target = 'local-disposable'" -f supabase/fixtures/ct-094/setup.sql >/tmp/crb.out 2>&1 \
  || { echo "ct-094 setup did not apply"; grep -m3 -E "ERROR|refus" /tmp/crb.out; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $OUT with (force)" -c "alter database $B rename to $OUT" >/dev/null || exit 2; B=$OUT
echo "$B: $($PSQL -X -At -d $B -c "select count(*) from profiles where id::text like 'c094%'") fixture accounts, $($PSQL -X -At -d $B -c "select count(*) from clubs where slug like 'ct-%'") clubs"
