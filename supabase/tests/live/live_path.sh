#!/usr/bin/env bash
# WS10 (9 Dec): which migrations can reach LIVE as live-db.yml stands. Live is at 0093 and its workflow lists steps up
# to 0112 and never the payment migrations (0105-0110, 0114). This builds a scratch database along exactly that path
# (0001-0104, 0111, 0112) and tries every later migration in order, reporting the ones that cannot apply. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/live/live_path.sh
# Exit 0 always: it reports a fact for the release graph (docs/release/LIVE-STEPS-9DEC.md), it does not judge it.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_livepath
$PSQL -q -X -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || exit 2
trap '$PSQL -q -X -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -c 'set client_min_messages to warning' -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); num=${n:0:4}
  case $num in 0105|0106|0107|0108|0109|0110|0114) continue;; esac
  [[ "$num" > "0112" ]] && continue
  $PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "cannot build the live path: $n"; exit 2; }
done
echo "live path built: 0001-0104, 0111, 0112 (no payment migrations)"
blocked=0
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); num=${n:0:4}
  [[ "$num" > "0112" ]] || continue; [ "$num" = 0114 ] && continue
  err=$($PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" 2>&1 | grep -m1 ERROR | sed 's/^.*ERROR:  //')
  if [ -n "$err" ]; then echo "BLOCKED $n: $err"; blocked=$((blocked + 1)); else echo "ok      $n"; fi
done
echo "$blocked migrations cannot reach live without the payment migrations"
