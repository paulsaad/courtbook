#!/usr/bin/env bash
# Every jq filter that mobile-update.yml applies to an Expo JSON answer, run on the answer's REAL shape (eas-cli 28.1.1,
# the version the workflow installed in run #61), so a format mismatch shows here and not in a release run (5 Dec).
#   bash .github/tests/eas-json-shapes.test.sh
# The filters are read from the workflow file itself, so the test always checks what the workflow really runs.
# Shapes (eas-cli 28.1.1 source; printJsonOnlyOutput drops nulls and __typename):
#   eas update --json                  → [ {id, createdAt, group, branch, message, runtimeVersion, platform, …} ]
#   eas update:view <group> --json     → the same list (plus signed file URLs): createdAt, raw message, gitCommitHash.
#                                          The order check reads time and commit HERE (17 Dec night, run #76)
#   eas update:republish … --json      → the raw UpdateFragment list: {id, group, platform, runtime{…}, branch{id,name}, …}
#   eas update:list --branch … --json  → {name, id, currentPage: [ {message, runtimeVersion, isRollBackToEmbedded,
#                                          group, platforms, …} ]}   (no createdAt: the time is inside message)
#   eas build:list --json              → [ BuildFragment ]: runtime{id,version}, fingerprint{id,hash}, updateChannel{id,name}
# The approved-build gate (build:view) has its own test: approved-build-gate.test.sh.
set -u
root=$(cd "$(dirname "$0")/../.." && pwd)
wf="$root/.github/workflows/mobile-update.yml"
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1"; echo "  got:  $2"; echo "  want: $3"; fi; }
# the single-quoted jq program on the workflow line that contains $1
filter() { grep -F -- "$1" "${2:-$wf}" | head -1 | sed -E "s/^[^']*jq -r '//; s/' [^']*\$//"; }

G=6a1f0000-0000-0000-0000-0000000000aa
pub='[{"id":"u-ios","createdAt":"2026-12-06T10:00:00.000Z","group":"'$G'","branch":"staging","message":"0.7.0 corrective OTA 1 [rel@33863e8]","runtimeVersion":"0.7.0","platform":"ios","isRollBackToEmbedded":false,"gitCommitHash":"33863e84"}]'
F=$(filter '/tmp/update-$p.json >> "$GITHUB_STEP_SUMMARY"')
check "publish summary (eas update --json)" "$(printf '%s' "$pub" | jq -r "$F")" "- ios: update u-ios · group $G · runtime 0.7.0"

view='[{"id":"u-ios","group":"'$G'","branch":"staging","message":"m","runtimeVersion":"0.7.0","platform":"ios","assetMapUrl":null},{"id":"u-and","group":"'$G'","branch":"staging","message":"m","runtimeVersion":"0.7.0","platform":"android"}]'
# the rollback's group check moved to its own script (review 5 Dec: one platform per group; own test too)
F=$(filter 'branches=$(jq -r' "$root/.github/scripts/rollback-group-check.sh")
check "rollback-to-previous: the group's branch (update:view --json)" "$(printf '%s' "$view" | jq -r "$F")" "staging"
mixed='[{"id":"a","group":"'$G'","branch":"preview","platform":"ios"},{"id":"b","group":"'$G'","branch":"staging","platform":"android"}]'
check "rollback-to-previous: a group on two branches is not 'staging'" "$(printf '%s' "$mixed" | jq -r "$F")" "preview,staging"

rep='[{"id":"n-ios","group":"g2","message":"m","createdAt":"2026-12-06T10:00:00.000Z","runtime":{"id":"r","version":"0.7.0"},"platform":"ios","branch":{"id":"b","name":"staging"},"isRollBackToEmbedded":false}]'
F=$(filter '/tmp/update.json >> "$GITHUB_STEP_SUMMARY"')
check "rollback-to-previous summary (republish --json, raw UpdateFragment)" "$(printf '%s' "$rep" | jq -r "$F")" "- ios: now update n-ios"

list='{"name":"staging","id":"br","currentPage":[{"branch":"staging","message":"\"0.7.0 corrective OTA 1\" (2 hours ago by paul)","runtimeVersion":"0.7.0","isRollBackToEmbedded":false,"group":"'$G'","platforms":"android, ios"},{"message":"(1 day ago by paul)","runtimeVersion":"0.7.0","isRollBackToEmbedded":true,"group":"g0","platforms":"android, ios"}]}'
F=$(filter '.currentPage[]?')
out=$(printf '%s' "$list" | jq -r "$F")
check "recent updates (update:list --json): runtime, platforms, rollback, message; no 'null'" "$out" "- group $G · runtime 0.7.0 · android, ios · \"0.7.0 corrective OTA 1\" (2 hours ago by paul)
- group g0 · runtime 0.7.0 · android, ios · rollback to built-in · (1 day ago by paul)"
check "recent updates: an empty channel prints nothing" "$(printf '%s' '{"currentPage":[]}' | jq -r "$F")" ""

blist='[{"id":"b1","status":"FINISHED","platform":"IOS","createdAt":"2026-12-05T14:41:51.000Z","appVersion":"0.7.0","updateChannel":{"id":"c","name":"staging"},"runtime":{"id":"r","version":"0.7.0"},"fingerprint":{"id":"f","hash":"f45ced20"}}]'
F=$(filter '// "not recorded")')
check "fingerprint diagnostics (build:list --json): runtime and fingerprint read from their objects" "$(printf '%s' "$blist" | jq -r "$F")" "  2026-12-05T14:41:51.000Z build b1 version 0.7.0 runtime 0.7.0 fingerprint f45ced20"
check "fingerprint step counts builds (jq length on the list)" "$(printf '%s' "$blist" | jq length)" "1"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
