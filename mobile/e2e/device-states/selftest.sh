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
bash ../supabase/tests/api/stop.sh >/dev/null 2>&1 || true
exit $fail
