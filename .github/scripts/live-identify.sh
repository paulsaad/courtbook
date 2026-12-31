#!/usr/bin/env bash
# Which stage is this database's STRUCTURE at? READ ONLY. Compares the DEFINITION of every object, not only its name (what
# exactly: supabase/live/production_inventory.sql), with inventories built from the repository's own files. "0077-live" is
# 0077 as production is recorded: two trigger functions without a right for signed-in users (production_0077_live.sql).
#   live-identify.sh <db>            prints "STRUCTURE exact: NNNN", or the nearest one and every difference
#   live-identify.sh <db> <NNNN>     the same, and fails unless it is exactly NNNN
set -uo pipefail
db=${1:?db}; want=${2:-}; here=$(cd "$(dirname "$0")" && pwd); D=$here/../../supabase/live/production_inventory
now=$(mktemp); trap 'rm -f "$now"' EXIT
psql "$db" -X -q -At -v ON_ERROR_STOP=1 -f "$here/../../supabase/live/production_inventory.sql" > "$now" || { echo "::error::the structure could not be read"; exit 1; }
[ "$(wc -l < "$now")" -gt 100 ] || { echo "::error::too few objects: this is not the MatchSlot database"; exit 1; }
best=""; bestn=999999
for f in "$D"/*.txt; do n=$(LC_ALL=C diff "$f" "$now" | grep -c '^[<>]'); [ "$n" -lt "$bestn" ] && { bestn=$n; best=$f; }; done
s=$(basename "$best" .txt)
if [ "$bestn" = 0 ]; then echo "STRUCTURE exact: $s ($(wc -l < "$now") objects compared)"
else echo "STRUCTURE not exact: nearest $s, $bestn differing lines ('<' only in the files, '>' only in this database):"; LC_ALL=C diff "$best" "$now" | grep '^[<>]' | cut -c1-700 | head -60; fi
[ -z "$want" ] && exit 0
[ "$bestn" = 0 ] && [ "${s%%-*}" = "$want" ] || { echo "::error::the structure is not exactly $want"; exit 1; }
