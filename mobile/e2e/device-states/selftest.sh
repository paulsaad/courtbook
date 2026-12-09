#!/usr/bin/env bash
# Self-test of the device-state tooling (LOCAL): every scenario loads and verifies on a fresh database; the tooling
# refuses non-local targets and an unmarked session; a damaged state fails its check.   bash e2e/device-states/selftest.sh <stage>
set -u
cd "$(dirname "$0")/../.."
stage=${1:?stage}; fail=0
ok() { echo "PASS  $1"; }; bad() { echo "FAIL  $1"; fail=1; }
dir=e2e/device-states
for s in $(cd $dir && ls *.sql | grep -v -e '^00-common.sql$' -e '^verify.sql$' | sed 's/\.sql$//'); do
  bash $dir/load.sh "$stage" "$s" >/tmp/ds-$s.log 2>&1 && grep -q "verified: $s" /tmp/ds-$s.log && ok "scenario $s alone loads and verifies" || bad "scenario $s (see /tmp/ds-$s.log)"
done
bash $dir/load.sh "$stage" >/tmp/ds-all.log 2>&1 && grep -q "verified: " /tmp/ds-all.log && ok "all scenarios together" || bad "all scenarios (see /tmp/ds-all.log)"
PGHOST=db.example.invalid bash $dir/load.sh "$stage" booking >/dev/null 2>&1 && bad "a remote PGHOST was not refused" || ok "a remote PGHOST is refused"
SUPABASE_URL=https://example.supabase.co bash $dir/load.sh "$stage" booking >/dev/null 2>&1 && bad "a remote SUPABASE_URL was not refused" || ok "a remote SUPABASE_URL is refused"
EXPO_PUBLIC_SUPABASE_URL=https://example.supabase.co bash $dir/load.sh "$stage" booking >/dev/null 2>&1 && bad "a remote EXPO_PUBLIC_SUPABASE_URL was not refused" || ok "a remote EXPO_PUBLIC_SUPABASE_URL is refused"
sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -f $dir/00-common.sql >/dev/null 2>&1 && bad "an unmarked session was not refused" || ok "an unmarked session (no loader mark) is refused"
sudo -u postgres env PGOPTIONS="-c courtbook.fixture_target=local-disposable" psql -X -q -v ON_ERROR_STOP=1 -d postgres -f $dir/00-common.sql >/dev/null 2>&1 && bad "another database was not refused" || ok "another database is refused"
sudo -u postgres psql -X -q -d courtbook_api -c "delete from match_messages where body = 'Device message 07'" >/dev/null
sudo -u postgres env PGOPTIONS="-c courtbook.fixture_target=local-disposable" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -v scenarios=chat -f $dir/verify.sql >/dev/null 2>&1 && bad "a damaged chat state passed its check" || ok "a damaged state fails its check"
# --- fixture contract (A2, 9 Dec): version, identity, hashes, cross-boundary, staging gates; each refused with nothing written
ver=$(node $dir/fixtures.mjs version)
M="-c courtbook.fixture_target=local-disposable"
fxrows() { sudo -u postgres psql -X -At -d courtbook_api -c "select (select count(*) from clubs where id::text like 'de0000c_-%') + (select count(*) from bookings where club_id::text like 'de0000c_-%') + (select count(*) from matches where organizer_id::text like 'de00000_-%')"; }
reset_db() { bash e2e/db/build.sh "$stage" >/dev/null 2>&1; }
reset_db
sudo -u postgres env PGOPTIONS="$M -c courtbook.fixture_version=dfx-079-old" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -f $dir/00-common.sql >/tmp/ds-v.log 2>&1 \
  && bad "an unsupported fixture version was not refused" || { grep -q "not supported" /tmp/ds-v.log && [ "$(fxrows)" = 0 ] && ok "an unsupported fixture version is refused; nothing written" || bad "version refusal (see /tmp/ds-v.log)"; }
sudo -u postgres psql -X -q -d courtbook_api -c "insert into auth.users (id, email) values ('de00000a-0000-4000-8000-0000000000da', 'device.bravo@courtbook.test')" >/dev/null
sudo -u postgres env PGOPTIONS="$M -c courtbook.fixture_version=$ver" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -f $dir/00-common.sql >/tmp/ds-i.log 2>&1 \
  && bad "a swapped identity was not refused" || { grep -q "not exactly the five id/email pairs" /tmp/ds-i.log && [ "$(fxrows)" = 0 ] && ok "a swapped id/email identity is refused; nothing written" || bad "identity refusal (see /tmp/ds-i.log)"; }
reset_db
sudo -u postgres psql -X -q -d courtbook_api -c "insert into auth.users (id, email) values ('de00000f-0000-4000-8000-0000000000df', 'device.extra@courtbook.test')" >/dev/null
sudo -u postgres env PGOPTIONS="$M -c courtbook.fixture_version=$ver" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -f $dir/00-common.sql >/tmp/ds-x.log 2>&1 \
  && bad "an unknown account in the fixture namespace was not refused" || { grep -q "1 unknown in the namespace" /tmp/ds-x.log && ok "an unknown account in the fixture namespace is refused" || bad "namespace refusal (see /tmp/ds-x.log)"; }
reset_db
sudo -u postgres psql -X -q -d courtbook_api -c "insert into clubs (id, name, slug, payment_mode, timezone) values ('de0000c1-0000-4000-8000-0000000000c1', 'A Real Club', 'a-real-club', 'at_desk', 'Asia/Beirut')" >/dev/null
sudo -u postgres env PGOPTIONS="$M -c courtbook.fixture_version=$ver" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -f $dir/00-common.sql >/tmp/ds-c.log 2>&1 \
  && bad "a fixture club id held by a real club was not refused" || { grep -q "held by a club that is not a fixture club" /tmp/ds-c.log && ok "a fixture club id held by a real club is refused (cross-boundary)" || bad "cross-boundary refusal (see /tmp/ds-c.log)"; }
reset_db
sudo -u postgres psql -X -q -d courtbook_api -c "create schema if not exists staging_meta; create table if not exists staging_meta.applied (name text primary key)" >/dev/null
sudo -u postgres env PGOPTIONS="-c courtbook.fixture_target=staging-reviewed -c courtbook.fixture_authorized=load\ device\ fixtures\ on\ staging" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -f $dir/00-common.sql >/tmp/ds-s.log 2>&1 \
  && bad "staging mode in the local database was not refused" || { grep -q "refusing" /tmp/ds-s.log && [ "$(fxrows)" = 0 ] && ok "the staging mark is refused in the local disposable database" || bad "staging-mode refusal (see /tmp/ds-s.log)"; }
# a scratch database that looks like staging to the gates (the staging marker, no 0135): the gates run before any row is written
sudo -u postgres psql -X -q -d postgres -c "drop database if exists courtbook_fxstage" -c "create database courtbook_fxstage" >/dev/null 2>&1
sudo -u postgres psql -X -q -d courtbook_fxstage -c "create schema staging_meta; create table staging_meta.applied (name text primary key); insert into staging_meta.applied values ('0134_lock_order_fixes.sql')" >/dev/null
SM="-c courtbook.fixture_target=staging-reviewed -c courtbook.fixture_authorized=load\ device\ fixtures\ on\ staging"
sudo -u postgres env PGOPTIONS="$SM" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_fxstage -f $dir/00-common.sql >/tmp/ds-s1.log 2>&1 \
  && bad "staging without a fixture version was not refused" || { grep -q "did not name the fixture version" /tmp/ds-s1.log && ok "staging without a fixture version is refused" || bad "staging version refusal (see /tmp/ds-s1.log)"; }
sudo -u postgres env PGOPTIONS="$SM -c courtbook.fixture_version=$ver" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_fxstage -f $dir/00-common.sql >/tmp/ds-s2.log 2>&1 \
  && bad "staging without 0135 was not refused" || { grep -q "not at 0135" /tmp/ds-s2.log && ok "staging that is not at 0135 is refused (schema compatibility)" || bad "schema refusal (see /tmp/ds-s2.log)"; }
sudo -u postgres psql -X -q -d postgres -c "drop database if exists courtbook_fxstage" >/dev/null 2>&1
t=$(mktemp -d); cp $dir/*.sql $dir/fixtures.json $dir/fixtures.mjs "$t/"; echo "-- tampered" >> "$t/chat.sql"
node "$t/fixtures.mjs" check >/tmp/ds-h.log 2>&1 && bad "a tampered file passed the manifest check" || { grep -q "chat.sql sha256" /tmp/ds-h.log && ok "a file whose sha256 differs from the manifest is refused"; }
cp $dir/fixtures.json "$t/"; sed -i 's/"format": 1/"format": 2/' "$t/fixtures.json"
node "$t/fixtures.mjs" check >/tmp/ds-h2.log 2>&1 && bad "an unknown manifest format passed" || ok "an unknown manifest format is refused"
rm -rf "$t"
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
exit $fail
