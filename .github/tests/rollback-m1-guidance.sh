#!/usr/bin/env bash
# F-UD1 (9 Dec): after 0126 (M1 restrict) the pre-M1 website must never be served again. No undo file for a migration
# applied after 0126 may tell the operator to roll the website back first, and none may suggest the two unsafe
# website overrides as a way out. Checked on the files as written (fails on any regression), with a control.
set -u
cd "$(dirname "$0")/../.."
fail=0
check() {   # <file>
  local f=$1 n; n=$(basename "$f" | cut -c1-4)
  [ "$n" -gt 0126 ] 2>/dev/null || return 0
  if grep -qiE "roll (the )?website( \(and any app build\))?[^.]*back first|website back first|roll the website back FIRST" "$f"; then
    echo "FAIL $f tells the operator to roll the website back first"; fail=1; fi
  if grep -qE "unless NEXT_PUBLIC_(DESK_LEGACY_BOOKING|UNQUOTED_BOOKING)=1" "$f"; then
    echo "FAIL $f offers an unsafe website override as a way out"; fail=1; fi
  if grep -qE "^--.*ORDER( \(|:)" "$f" && ! grep -qE "KEEP the current" "$f"; then
    echo "FAIL $f states an ORDER without keeping the current (M1-switched) website"; fail=1; fi
}
for f in supabase/rollback/01[2-9][0-9]_down.sql; do [ -f "$f" ] && check "$f"; done
[ $fail = 0 ] && echo "ok   every undo after 0126 keeps the M1-switched website"
# control: the 0128 header as it was before F-UD1 must be caught
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
printf -- '-- ORDER: roll the website back FIRST. A website with #325 meeting a database without 0128 refuses walk-ins\n-- (desk_update_required) unless NEXT_PUBLIC_DESK_LEGACY_BOOKING=1, which books without duplicate protection.\n' > "$tmp/0128_down.sql"
out=$(fail=0; check "$tmp/0128_down.sql"; echo "$fail")
echo "$out" | grep -q "roll the website back first" && echo "ok   control: the pre-F-UD1 0128 header is caught" || { echo "FAIL control not caught"; fail=1; }
exit $fail
