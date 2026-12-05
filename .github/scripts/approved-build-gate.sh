#!/usr/bin/env bash
# An update may only be published (or checked) against the builds Paul approved and installed (review 5 Dec).
#   bash approved-build-gate.sh <channel> <platforms: "ios", "android" or "ios android"> <build ids, comma-separated>
# Run from mobile/. For every platform being sent, exactly one of the named builds must be that platform's, and it must
#   be FINISHED, on this channel, with this app.json version as app version and runtime version, and carry exactly the
#   native fingerprint of the code being sent (`expo-updates fingerprint:generate`, as the gate before this one).
# Anything missing, unreadable, ambiguous or different stops the run. A build named but not needed is ignored.
# FINGERPRINT_CMD overrides the fingerprint command (tests).
#
# The answer read here is `eas build:view <id> --json`: eas-cli prints its GraphQL BuildFragment as is, with null fields
# and __typename removed (eas-cli 28.1.1: commands/build/view.js → printJsonOnlyOutput). In that shape (workflow run #61,
# 5 Dec) several values are OBJECTS, not strings:
#   status "FINISHED" · platform "IOS"/"ANDROID" · appVersion "0.7.0" · id
#   updateChannel { id, name }   runtime { id, version }   fingerprint { id, hash }
# Older or other shapes are also accepted: channel / updateChannel as a plain string, channel { name }, runtimeVersion,
# fingerprintHash. Every value must be a STRING: an object where a string is expected is never compared or printed
# as if it were one. If two places give two different values (e.g. channel "a" and updateChannel.name "b"), the run stops.
# All builds and all checks are evaluated first, and every problem is reported together, so one run shows everything.
set -u
channel=$1; platforms=$2; ids=$3
fail() { echo "::error::$1 Nothing was published."; exit 1; }
[ -n "$ids" ] || fail "Name the approved build IDs (one per platform, comma-separated; e.g. the installed staging builds)."
version=$(jq -r .expo.version app.json) || fail "Could not read the app version."
[ -n "$version" ] && [ "$version" != null ] || fail "Could not read the app version."

# One value from a build's JSON, read from the given candidate paths. Only strings count. Prints the value; exit 2 when
# none is a string, 3 when the strings disagree.
field() {  # field <file> <jq array of candidates>
  local vals
  vals=$(jq -r "[ $2 ] | map(select(type == \"string\" and length > 0)) | unique | .[]" "$1" 2>/dev/null) || return 2
  local n; n=$(printf '%s' "$vals" | grep -c . || true)
  [ "$n" -eq 0 ] && return 2
  [ "$n" -gt 1 ] && { printf '%s' "$vals" | paste -sd'|' -; return 3; }
  printf '%s' "$vals"
}
ST='.status'
PL='.platform'
CH='(.updateChannel | if type == "object" then .name else . end), (.channel | if type == "object" then .name else . end)'
AV='.appVersion'
RT='(.runtime | if type == "object" then .version else . end), .runtimeVersion'
FP='(.fingerprint | if type == "object" then .hash else . end), .fingerprintHash'
ID='.id'

declare -A by_platform=()
IFS=',' read -r -a list <<< "$ids"
for raw in "${list[@]}"; do
  id=$(printf '%s' "$raw" | tr -d '[:space:]'); [ -n "$id" ] || continue
  [[ "$id" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || fail "'$id' is not an Expo build ID."
  json=$(eas build:view "$id" --json 2>/dev/null) || fail "Could not read build $id."
  f=$(mktemp); printf '%s' "$json" > "$f"
  jq -e 'type == "object"' "$f" >/dev/null 2>&1 || fail "Build $id: the answer is not a JSON object."
  got=$(field "$f" "$ID") || fail "Build $id: the answer carries no build id."
  [ "$got" = "$id" ] || fail "Asked for build $id but the answer is about '$got'."
  p=$(field "$f" "$PL") || fail "Build $id has no readable platform."
  p=$(printf '%s' "$p" | tr '[:upper:]' '[:lower:]')
  case "$p" in ios|android) ;; *) fail "Build $id has an unexpected platform '$p'." ;; esac
  [ -z "${by_platform[$p]:-}" ] || fail "Two approved builds named for $p ($id and ${by_platform[$p]})."
  by_platform[$p]=$id
  mv "$f" "/tmp/approved-$p.json"
done

problems=()
for p in $platforms; do
  id=${by_platform[$p]:-}
  if [ -z "$id" ]; then problems+=("No approved $p build was named."); continue; fi
  j=/tmp/approved-$p.json
  before=${#problems[@]}   # this build's own problems are counted from here (review 5 Dec: no "matches" if any)
  # each value, or a recorded problem (no subshell: every problem must reach the list)
  status=""; ch=""; appv=""; rt=""; fp=""
  for spec in "status|$ST" "ch|$CH" "appv|$AV" "rt|$RT" "fp|$FP"; do
    var=${spec%%|*}; path=${spec#*|}
    case $var in status) label=status ;; ch) label=channel ;; appv) label="app version" ;; rt) label="runtime version" ;; fp) label=fingerprint ;; esac
    v=$(field "$j" "$path"); rc=$?
    if [ $rc -eq 2 ]; then problems+=("Approved $p build $id: no readable $label in Expo's answer.")
    elif [ $rc -eq 3 ]; then problems+=("Approved $p build $id: conflicting $label values ($v).")
    elif [ $rc -ne 0 ]; then problems+=("Approved $p build $id: could not read $label.")
    else printf -v "$var" '%s' "$v"; fi
  done
  status=$(printf '%s' "$status" | tr '[:lower:]' '[:upper:]')
  # what was read, for the record (no secrets: these are build metadata)
  echo "$p build $id: status ${status:-?} · channel ${ch:-?} · app version ${appv:-?} · runtime ${rt:-?} · fingerprint ${fp:-?}"
  [ -z "$status" ] || [ "$status" = FINISHED ] || problems+=("Approved $p build $id is '$status', not finished.")
  [ -z "$ch" ] || [ "$ch" = "$channel" ] || problems+=("Approved $p build $id is on channel '$ch', not $channel.")
  [ -z "$appv" ] || [ "$appv" = "$version" ] || problems+=("Approved $p build $id is version '$appv'; this code is $version.")
  [ -z "$rt" ] || [ "$rt" = "$version" ] || problems+=("Approved $p build $id has runtime '$rt'; this code's runtime is $version.")
  if [ -n "${FINGERPRINT_CMD:-}" ]; then hash=$($FINGERPRINT_CMD "$p"); else hash=$(npx expo-updates fingerprint:generate --platform "$p" | jq -r .hash); fi
  if [ -z "$hash" ] || [ "$hash" = null ]; then problems+=("Could not compute this code's $p fingerprint.")
  elif [ -n "$fp" ] && [ "$fp" != "$hash" ]; then problems+=("This code's $p fingerprint $hash differs from approved build $id ($fp): it would not be safe on that build.")
  fi
  # Only when EVERY check of this build passed (status, channel, version, runtime and fingerprint): a fingerprint that
  # agrees while another field fails is not a match, and must never be printed as one.
  if [ ${#problems[@]} -eq "$before" ]; then echo "$p: matches approved build $id (channel $channel, version and runtime $version, fingerprint $hash)"
  else echo "$p: approved build $id does NOT match (see the errors below)"; fi
done

if [ ${#problems[@]} -gt 0 ]; then
  for m in "${problems[@]}"; do echo "::error::$m"; done
  fail "${#problems[@]} problem(s) with the approved builds (listed above)."
fi
