#!/usr/bin/env bash
# Builds supabase/live/production_inventory/<stage>.txt from the migration files on a scratch LOCAL database; --check
# compares instead of writing. Run as the role postgres (sudo -u postgres).
set -u; cd "$(dirname "$0")/../../.."; D=prod_inventory; O=supabase/live/production_inventory; bad=0; N=$(mktemp)
last=$(ls supabase/migrations | sed -n 's/^\([0-9]\{4\}\)_.*/\1/p' | sort | tail -1)
psql -X -q -d postgres -c "drop database if exists $D with (force)" -c "create database $D" >/dev/null 2>&1 || exit 2
psql -X -q -d $D -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
for f in supabase/migrations/*.sql; do
  psql -X -q -d $D -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "$f failed"; exit 1; }
  n=$(basename "$f"); n=${n:0:4}
  case "$n" in 0077|0093|0104|"$last") ;; *) continue ;; esac
  psql -X -q -At -d $D -v ON_ERROR_STOP=1 -f supabase/live/production_inventory.sql > "$N" || exit 1
  if [ "${1:-}" = --check ]; then cmp -s "$N" "$O/$n.txt" && echo "ok   $n" || { echo "FAIL $n: run make_production_inventory.sh"; bad=1; }
  else cat "$N" > "$O/$n.txt" 2>/dev/null || cat "$N" > "/tmp/inventory_$n.txt"; echo "$n: $(wc -l < "$N") objects"; fi
done
psql -X -q -d postgres -c "drop database $D" >/dev/null 2>&1; exit $bad
