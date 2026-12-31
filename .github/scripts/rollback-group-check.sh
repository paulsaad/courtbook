#!/usr/bin/env bash
# rollback-to-previous: the group pasted into the run must be this app's own update, for exactly the platform the run
# rolls back (review 5 Dec: the workflow publishes one platform at a time, so every published update is one group per
# platform; OTA 1 is iOS 8d25bfab-… and Android de1cd94c-…. One run brings back one platform's group).
#   bash rollback-group-check.sh <channel> <platform: ios|android> <update:view --json file>
set -u
channel=$1; platform=$2; file=$3
fail() { echo "::error::$1 Nothing was done."; exit 1; }
case "$platform" in ios|android) ;; *) fail "Roll back one platform at a time (ios or android), each with its own group." ;; esac
jq -e 'type == "array" and length > 0' "$file" >/dev/null 2>&1 || fail "The group has no updates (or EAS answered something else)."
branches=$(jq -r '[.[] | (.branch | if type == "object" then .name else . end) // ""] | unique | join(",")' "$file")
[ "$branches" = "$channel" ] || fail "The group is on '${branches:-unknown}', not on this app's channel $channel."
platforms=$(jq -r '[.[].platform // "" | ascii_downcase] | unique | join(",")' "$file")
[ "$platforms" = "$platform" ] || fail "The group holds '${platforms:-unknown}', not $platform: paste this platform's own group."
echo "Group is $channel's $platform update."
