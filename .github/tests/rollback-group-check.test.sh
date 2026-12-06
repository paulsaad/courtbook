#!/usr/bin/env bash
# rollback-to-previous accepts only this channel's group for the platform being rolled back (review 5 Dec: OTA 1 was
# published as two groups, iOS 8d25bfab-… and Android de1cd94c-…; one group never covers both platforms).
#   bash .github/tests/rollback-group-check.test.sh
set -u
here=$(cd "$(dirname "$0")/.." && pwd); f=$(mktemp)
pass=0; fail=0
t() { local want=$1 platform=$2 json=$3 note=$4; printf '%s' "$json" > "$f"
  bash "$here/scripts/rollback-group-check.sh" staging "$platform" "$f" >/tmp/rg.out 2>&1; local got=$?
  if [ "$got" = "$want" ]; then pass=$((pass+1)); echo "ok   $note"; else fail=$((fail+1)); echo "FAIL [$want] $note"; cat /tmp/rg.out; fi; }
I=8d25bfab-b4ed-4582-a583-11534ed5e70d; A=de1cd94c-51c9-4aba-b963-65796f654ffc
ios='[{"id":"u1","group":"'$I'","branch":"staging","platform":"ios","runtimeVersion":"0.7.0"}]'
and='[{"id":"u2","group":"'$A'","branch":"staging","platform":"android","runtimeVersion":"0.7.0"}]'
t 0 ios "$ios" "iOS group, platform ios"
t 0 android "$and" "Android group, platform android"
t 1 android "$ios" "iOS group pasted for android"
t 1 ios "$and" "Android group pasted for ios"
t 1 all "$ios" "platform all is refused"
both='[{"id":"a","group":"g","branch":"staging","platform":"ios"},{"id":"b","group":"g","branch":"staging","platform":"android"}]'
t 1 ios "$both" "a two-platform group is not one platform's"
t 0 ios '[{"id":"u1","group":"g","branch":{"id":"b","name":"staging"},"platform":"IOS"}]' "branch as an object, platform upper-case"
t 1 ios '[{"id":"u1","group":"g","branch":"production","platform":"ios"}]' "another channel's group"
t 1 ios '[]' "empty answer"
t 1 ios '{"error":"not found"}' "not a list"
t 1 ios '[{"id":"u1","group":"g","platform":"ios"}]' "no branch"
grep -q "Nothing was done" /tmp/rg.out && { pass=$((pass+1)); echo "ok   says nothing was done"; } || { fail=$((fail+1)); echo "FAIL message"; }
rm -f "$f"; echo "rollback-group-check: $pass passed, $fail failed"; [ "$fail" = 0 ]
