#!/usr/bin/env bash
# Mobile update: the run's inputs are checked BEFORE anything else (review 5 Dec: run #63 was a publish with no
# approved builds; the EAS environment step had already written the app's settings when the gate refused it).
# Runs in the target job, which holds no secret, so a wrong run stops before approval and before any EAS call.
#   bash update-inputs.sh <action> <platform: ios|android|all> <approved_builds> <group>
set -u
action=$1; platform=$2; approved=$3; group=$4
fail() { echo "::error::$1 Nothing was done."; exit 1; }
uuid='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
case "$platform" in ios|android) need=1 ;; all) need=2 ;; *) fail "Unknown platform '$platform'." ;; esac
case "$action" in
  publish|check)
    [ -z "$group" ] || fail "'group' is only for rollback-to-previous; leave it empty for $action."
    [ -n "$(printf '%s' "$approved" | tr -d '[:space:],')" ] || fail "$action needs approved_builds: the installed, approved build IDs (one per platform, comma-separated)."
    ids=()
    IFS=',' read -r -a parts <<< "$approved"
    for raw in "${parts[@]}"; do
      id=$(printf '%s' "$raw" | tr -d '[:space:]'); [ -n "$id" ] || continue
      [[ "$id" =~ $uuid ]] || fail "'$id' is not an Expo build ID (lower-case UUID)."
      for seen in "${ids[@]:-}"; do [ "$seen" != "$id" ] || fail "Build $id is named twice."; done
      ids+=("$id")
    done
    [ "${#ids[@]}" -ge "$need" ] || fail "platform '$platform' needs $need approved build ID(s); ${#ids[@]} given."
    [ "${#ids[@]}" -le 2 ] || fail "At most two approved builds (one per platform); ${#ids[@]} given."
    echo "Inputs: $action for $platform against ${ids[*]}" ;;
  rollback-to-previous)
    [ "$platform" != all ] || fail "rollback-to-previous brings back one platform's group: run it once with platform=ios and the iOS group, once with platform=android and the Android group."
    [[ "$group" =~ $uuid ]] || fail "rollback-to-previous needs 'group': the update group ID to bring back (from a run summary)."
    echo "Inputs: rollback-to-previous to group $group ($platform)" ;;
  rollback-to-built-in)
    [ -z "$group" ] || fail "'group' is only for rollback-to-previous; leave it empty for rollback-to-built-in."
    echo "Inputs: rollback-to-built-in ($platform)" ;;
  *) fail "Unknown action '$action'." ;;
esac
