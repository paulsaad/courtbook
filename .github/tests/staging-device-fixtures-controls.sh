#!/bin/bash
# Negative controls for the device fixtures rehearsal (.github/tests/staging-device-fixtures.sh).
# Each control copies the fixture scripts, breaks ONE safety property, runs the whole rehearsal against the broken copy
# (FXS points the rehearsal at it) and requires that the checks guarding that property FAIL. A control that passes would
# mean the rehearsal cannot see that defect. The committed scripts are never modified.
#
# Local only, same inputs as the rehearsal (PGHOST, PGUSER, PGPASSWORD, FIXTURE_SRC, FIXTURE_PATCHED, PG_MODULE).
# Run from the repository root: bash .github/tests/staging-device-fixtures-controls.sh
set -u
ROOT=$(pwd); W=$(mktemp -d); trap 'rm -rf "$W"' EXIT; BAD=0

mutant() {  # name file old new: a copy of the scripts with one exact replacement (exactly one occurrence required)
  local d=$W/$1; mkdir -p "$d"
  cp "$ROOT/.github/scripts/device-fixtures.sh" "$d/"; cp -r "$ROOT/.github/scripts/device-fixtures" "$d/"
  # the script reads its SQL from a fixed repository path; only the copy is pointed at the broken SQL
  python3 - "$d/device-fixtures.sh" "here=.github/scripts/device-fixtures
" "here=$d/device-fixtures
" <<'PY' || { echo "CONTROL SETUP: $1: the script's SQL path line is not there exactly once"; exit 2; }
import sys; p, a, b = sys.argv[1:]; s = open(p).read()
if s.count(a) != 1: sys.exit(1)
open(p, 'w').write(s.replace(a, b))
PY
  python3 - "$d/$2" "$3" "$4" <<'PY' || { echo "CONTROL SETUP: $1: the text to replace is not there exactly once"; exit 2; }
import sys; p, a, b = sys.argv[1:]; s = open(p).read()
if s.count(a) != 1: sys.exit(1)
open(p, 'w').write(s.replace(a, b))
PY
}

expect() {  # name check-id...: run the rehearsal on the mutant; every listed check must FAIL
  local m=$1; shift; local log=$W/$m.log
  FXS=$W/$m timeout 1500 bash .github/tests/staging-device-fixtures.sh > "$log" 2>&1
  local missed=""
  for c in "$@"; do grep -q "^FAIL  $c " "$log" || missed="$missed $c"; done
  if [ -z "$missed" ] && grep -q "REHEARSAL: FAIL" "$log"; then
    echo "ok    control $m caught by: $*  ($(tail -1 "$log"))"
  else
    echo "FAIL  control $m NOT caught by:${missed:- (rehearsal passed)}"; BAD=$((BAD + 1))
    grep "^FAIL" "$log" | cut -c1-160 | sed 's/^/        | /'
  fi
}

REAL_GAME=77777777-8888-4999-8aaa-bbbbbbbbbbbb   # the rehearsal's real game (setup), with a real chat message

# C1 the guard no longer locks the fixture account rows: a sign-in racing retire or remove is no longer serialised
mutant c1-guard-no-lock device-fixtures/guard.sql "order by id for update;" "order by id;"
expect c1-guard-no-lock W1 W5

# C2 the end of remove no longer fails closed on a fixture session or refresh token that appeared during the remove
mutant c2-no-token-check device-fixtures/end-remove.sql \
  "raise exception 'refusing: a fixture session or refresh token exists at the end of remove; nothing was removed';" "null;"
expect c2-no-token-check W7

# C3 removal also deletes a REAL chat message: the script's own before/after comparison refuses (rolled back)
mutant c3-real-chat device-fixtures/remove-data.sql "-- Staging device fixtures:" \
  "delete from public.match_messages where match_id = '$REAL_GAME';
-- Staging device fixtures:"
expect c3-real-chat Q1 Q4

# C4 the same, with the script's own comparison switched off: the rehearsal's own checks must still see it (the real
# message is gone from the first load on: F19 counts every table, Q5 loses the message written during a load)
mutant c4-real-chat-unguarded device-fixtures/remove-data.sql "-- Staging device fixtures:" \
  "delete from public.match_messages where match_id = '$REAL_GAME';
-- Staging device fixtures:"
python3 - "$W/c4-real-chat-unguarded/device-fixtures/closure.sql" <<'PY' || { echo "CONTROL SETUP: c4"; exit 2; }
import sys; p = sys.argv[1]; s = open(p).read(); a = "if d is not null then raise exception 'refusing: real rows changed"
if s.count(a) != 1: sys.exit(1)
open(p, 'w').write(s.replace(a, "if false then raise exception 'refusing: real rows changed"))
PY
expect c4-real-chat-unguarded F19 Q5

echo
[ $BAD = 0 ] && echo "DEVICE FIXTURES NEGATIVE CONTROLS: PASS (4 of 4 caught)" || echo "DEVICE FIXTURES NEGATIVE CONTROLS: FAIL ($BAD not caught)"
[ $BAD = 0 ]
