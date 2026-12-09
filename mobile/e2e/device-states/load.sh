#!/usr/bin/env bash
# Loads device-acceptance starting states into the DISPOSABLE local test database (courtbook_api), then checks them.
#   bash e2e/device-states/load.sh <stage> [scenario ...]     (from mobile/; default: every scenario)
#   e.g. bash e2e/device-states/load.sh 080c4 payment-uncertain notifications
# LOCAL ONLY: rebuilds the local database at <stage> (e2e/db/build.sh, which refuses any non-local target), connects
# through the local socket as the postgres OS user, and marks the session so every SQL file refuses any other database.
# There is no option for staging or production: loading these states anywhere else is a separate step that needs
# Paul's explicit authorization (README.md).
set -eu
cd "$(dirname "$0")/../.."
stage=${1:?stage, e.g. 080c4}; shift || true
case "${PGHOST:-}" in ""|/var/run/postgresql|/tmp) ;; *) echo "refusing: PGHOST=$PGHOST is not a local socket"; exit 2;; esac
for v in SUPABASE_URL EXPO_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_URL DATABASE_URL PGDATABASE; do
  val=${!v:-}; case "$val" in ""|http://127.0.0.1*|http://localhost*|postgresql:///*|courtbook_api) ;; *) echo "refusing: $v points to a non-local target"; exit 2;; esac
done
dir=e2e/device-states
node $dir/fixtures.mjs check >/dev/null || { node $dir/fixtures.mjs check; exit 2; }
ver=$(node $dir/fixtures.mjs version)
all=$(cd $dir && ls *.sql | grep -v -e '^00-common.sql$' -e '^verify.sql$' | sed 's/\.sql$//')
want=$(echo ${*:-$all})
args=(-f $dir/00-common.sql)
for s in $want; do
  [ -f "$dir/$s.sql" ] || { echo "unknown scenario: $s (known: $(echo $all))"; exit 2; }
  args+=(-f "$dir/$s.sql")
done
bash e2e/db/build.sh "$stage"
sudo -u postgres env PGOPTIONS="-c courtbook.fixture_target=local-disposable -c courtbook.fixture_version=$ver" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api "${args[@]}" >/dev/null
sudo -u postgres env PGOPTIONS="-c courtbook.fixture_target=local-disposable -c courtbook.fixture_version=$ver" psql -X -q -v ON_ERROR_STOP=1 -d courtbook_api -v scenarios="$want" -f $dir/verify.sql
echo "device states loaded at $stage: $want"
echo "local API: http://127.0.0.1:54329 (stop: bash ../supabase/tests/api/stop.sh)"
