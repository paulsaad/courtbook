#!/usr/bin/env bash
# An update may only be published (or checked) against the builds Paul approved and installed (review 5 Dec).
#   bash approved-build-gate.sh <channel> <platforms: "ios", "android" or "ios android"> <build ids, comma-separated>
# Run from mobile/. For every platform being sent, exactly one of the named builds must be that platform's, and it must
#   be FINISHED, on this channel, with this app.json version as app version and runtime version, and carry exactly the
#   native fingerprint of the code being sent (`expo-updates fingerprint:generate`, as the gate before this one).
# Anything missing, unreadable or different stops the run. A build named but not needed (another platform) is ignored.
# FINGERPRINT_CMD overrides the fingerprint command (tests).
set -u
channel=$1; platforms=$2; ids=$3
fail() { echo "::error::$1 Nothing was published."; exit 1; }
[ -n "$ids" ] || fail "Name the approved build IDs (one per platform, comma-separated; e.g. the installed staging builds)."
version=$(jq -r .expo.version app.json) || fail "Could not read the app version."
[ -n "$version" ] && [ "$version" != null ] || fail "Could not read the app version."

declare -A by_platform=()
IFS=',' read -r -a list <<< "$ids"
for raw in "${list[@]}"; do
  id=$(printf '%s' "$raw" | tr -d '[:space:]'); [ -n "$id" ] || continue
  [[ "$id" =~ ^[0-9a-f-]{36}$ ]] || fail "'$id' is not an Expo build ID."
  json=$(eas build:view "$id" --json 2>/dev/null) || fail "Could not read build $id."
  p=$(printf '%s' "$json" | jq -r '.platform // empty' | tr '[:upper:]' '[:lower:]')
  [ -n "$p" ] || fail "Build $id has no platform."
  [ -z "${by_platform[$p]:-}" ] || fail "Two approved builds named for $p ($id and ${by_platform[$p]})."
  by_platform[$p]=$id
  printf '%s' "$json" > "/tmp/approved-$p.json"
done

for p in $platforms; do
  id=${by_platform[$p]:-}
  [ -n "$id" ] || fail "No approved $p build was named."
  j=/tmp/approved-$p.json
  status=$(jq -r '.status // empty' "$j" | tr '[:lower:]' '[:upper:]')
  ch=$(jq -r '.channel // .updateChannel // empty' "$j")
  appv=$(jq -r '.appVersion // empty' "$j")
  rt=$(jq -r '.runtimeVersion // .runtime.version // empty' "$j")
  fp=$(jq -r '.fingerprintHash // .fingerprint.hash // empty' "$j")
  [ "$status" = FINISHED ] || fail "Approved $p build $id is '$status', not finished."
  [ "$ch" = "$channel" ] || fail "Approved $p build $id is on channel '${ch:-unknown}', not $channel."
  [ "$appv" = "$version" ] || fail "Approved $p build $id is version '${appv:-unknown}'; this code is $version."
  [ "$rt" = "$version" ] || fail "Approved $p build $id has runtime '${rt:-unknown}'; this code's runtime is $version."
  [ -n "$fp" ] || fail "Approved $p build $id has no recorded fingerprint; compatibility can't be confirmed."
  if [ -n "${FINGERPRINT_CMD:-}" ]; then hash=$($FINGERPRINT_CMD "$p"); else hash=$(npx expo-updates fingerprint:generate --platform "$p" | jq -r .hash); fi
  [ -n "$hash" ] && [ "$hash" != null ] || fail "Could not compute this code's $p fingerprint."
  [ "$fp" = "$hash" ] || fail "This code's $p fingerprint $hash differs from approved build $id ($fp): it would not be safe on that build."
  echo "$p: matches approved build $id (channel $channel, version and runtime $version, fingerprint $hash)"
done
