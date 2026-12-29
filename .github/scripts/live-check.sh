#!/usr/bin/env bash
# One read-only check file against production. Same files and rules as staging (run-check.sh); the only difference is the
# name of the list of applied files: release_meta.applied here. staging_meta must never exist on production, because its
# presence is how every staging script recognises staging.
#   live-check.sh <db> <file> <mode> [<the one row that may stay red>]
set -uo pipefail
db=$1; file=$2; mode=$3; allow=${4:--}; here=$(cd "$(dirname "$0")" && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
case "$(basename "$file")" in
  launch1_*_live.sql) cp "$file" "$d/" ;;   # these refuse a database that HAS staging_meta: the name must stay
  *) sed 's/staging_meta\.applied/release_meta.applied/g' "$file" > "$d/$(basename "$file")"
     ! grep -q 'staging_meta' "$d/$(basename "$file")" || { echo "::error::$file still names staging_meta"; exit 1; } ;;
esac
out=$(bash "$here/run-check.sh" "$db" "$d/$(basename "$file")" "$mode" 2>&1); rc=$?
echo "$out"
[ $rc = 0 ] && exit 0
[ "$allow" != - ] && [ "$mode" = status ] || exit 1
red=$(psql "$db" -X -v ON_ERROR_STOP=1 -At -F '|' -c "set default_transaction_read_only = on" -f "$d/$(basename "$file")" 2>/dev/null | grep '|' | grep -v '|OK$' | cut -d'|' -f1)
[ "$red" = "$allow" ] || exit 1
echo "expected on Supabase, closed by the next unit: $allow"
