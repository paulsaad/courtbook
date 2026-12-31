#!/usr/bin/env bash
# WS10 (14 Dec): the comparison script must never report success when a protected file is changed, removed or replaced.
# Builds throwaway commits in a temporary clone (nothing is pushed) from a ref where the four files are as reviewed, and
# runs verify-lost-response-files.sh on each. Usage: bash docs/release/ws7/verify-lost-response-selftest.sh <good ref>
set -u
GOOD=${1:-origin/cand/090-app-p12}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(git -C "$HERE" rev-parse --show-toplevel); V="$HERE/verify-lost-response-files.sh"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
git clone -q --no-checkout "$REPO" "$T/r" && cd "$T/r" && git fetch -q "$REPO" "$GOOD" 2>/dev/null; git checkout -q --detach "$(git -C "$REPO" rev-parse "$GOOD")"
git config user.email selftest@example.invalid; git config user.name selftest
n=0; f=0
expect() { local name=$1 want=$2; bash "$V" HEAD >/tmp/lr_out 2>&1; local rc=$?; n=$((n+1))
  if [ "$rc" = "$want" ]; then echo "ok   $name (exit $rc)"; else f=$((f+1)); echo "FAIL $name (exit $rc, wanted $want)"; tail -2 /tmp/lr_out; fi; }
reset() { git checkout -q --detach "$(git -C "$REPO" rev-parse "$GOOD")"; }
F=mobile/lib/pendingReservation.ts
expect "S0 the reviewed files: UNCHANGED" 0
reset; printf '\n' >> $F; git commit -qam "one newline"; expect "S1 one byte added: CHANGED" 1
reset; sed -i '0,/./s/./ /' $F; git commit -qam "one char"; expect "S2 one character replaced (same length): CHANGED" 1
reset; git rm -q $F; git commit -qm "removed"; expect "S3 a file removed: MISSING" 1
reset; git mv $F mobile/lib/pendingReservation2.ts; git commit -qm "renamed"; expect "S4 a file renamed away: MISSING" 1
reset; c=$(cat $F); git rm -q $F; ln -s ../../README.md $F; git add $F; git commit -qm "symlink"; expect "S5 a file replaced by a symbolic link: CHANGED" 1
reset; git rm -q $F; mkdir -p $F; echo x > $F/index.ts; git add $F; git commit -qm "dir"; expect "S6 a file replaced by a directory: MISSING/CHANGED" 1
reset; for g in mobile/lib/testFaults.ts mobile/lib/testBuild.ts mobile/lib/appIdentity.ts; do printf ' ' >> $g; done; git commit -qam "three"; expect "S7 the three other files changed at once: CHANGED" 1
reset; cp "$V" /tmp/lr_v.sh; perl -0pi -e "s/EXPECT='.*?'\n/EXPECT=''\n/s" /tmp/lr_v.sh; bash /tmp/lr_v.sh HEAD >/tmp/lr_out 2>&1; rc=$?; n=$((n+1))
[ $rc = 1 ] && echo "ok   S8 an emptied expected list fails instead of passing (exit 1)" || { f=$((f+1)); echo "FAIL S8 emptied list (exit $rc)"; }
reset; bash "$V" does-not-exist >/dev/null 2>&1; rc=$?; n=$((n+1)); [ $rc = 2 ] && echo "ok   S9 an unknown ref is an error, not a pass (exit 2)" || { f=$((f+1)); echo "FAIL S9 (exit $rc)"; }
echo "$((n-f)) of $n self-tests passed"; [ $f = 0 ]
