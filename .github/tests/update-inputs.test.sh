#!/usr/bin/env bash
# The mobile update run's inputs are refused before anything happens when they are missing or malformed (review 5 Dec,
# run #63: a publish without approved builds had already changed EAS settings when it stopped).
#   bash .github/tests/update-inputs.test.sh
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
A=7b9371a8-d4f4-47ed-b85d-c1796a299fe9; I=b2397fa4-f8d9-4bde-9cda-96e87bc4ad40; G=0a1b2c3d-0000-4000-8000-00000000abcd
pass=0; fail=0
t() { local want=$1; shift; bash "$here/scripts/update-inputs.sh" "$@" >/tmp/ui.out 2>&1; local got=$?
  if [ "$got" = "$want" ]; then pass=$((pass+1)); echo "ok   $*"; else fail=$((fail+1)); echo "FAIL [$want] $*"; cat /tmp/ui.out; fi; }
t 0 check all "$A,$I" ""
t 0 publish all " $I , $A " ""
t 0 publish ios "$I" ""
t 0 check android "$A,$I" ""
t 1 publish all "" ""                    # run #63: no approved builds
t 1 check all "   " ""
t 1 publish all "$A" ""                  # one build for two platforms
t 1 publish all "$A,$A" ""               # the same build twice
t 1 publish all "$A,$I,$G" ""            # more than one per platform
t 1 publish all "latest,$I" ""
t 1 publish all "7B9371A8-D4F4-47ED-B85D-C1796A299FE9,$I" ""
t 1 publish all "$A,$I" "$G"             # a group with a publish is a mistake
t 1 rollback-to-previous all "" "$G"      # review 5 Dec: one group per platform (OTA 1 has two)
t 0 rollback-to-previous ios "" "8d25bfab-b4ed-4582-a583-11534ed5e70d"
t 0 rollback-to-previous android "" "de1cd94c-51c9-4aba-b963-65796f654ffc"
t 1 rollback-to-previous ios "" ""
t 1 rollback-to-previous android "" "not-a-group"
t 0 rollback-to-built-in all "" ""
t 1 rollback-to-built-in all "" "$G"
t 1 publish web "$A,$I" ""
t 1 deploy all "$A,$I" ""
bash "$here/scripts/update-inputs.sh" publish all "" "" >/tmp/ui.out 2>&1
if grep -q "Nothing was done" /tmp/ui.out; then pass=$((pass+1)); echo "ok   the refusal says nothing was done"; else fail=$((fail+1)); echo "FAIL message"; fi
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
