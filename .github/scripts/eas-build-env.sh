#!/usr/bin/env bash
# The build's EAS environment, written to a file for the API readiness probe (mobile/scripts/check-api-origin.mjs),
# with proof that every feature switch the environment has is readable there (review of #217, 4 Dec).
#   bash .github/scripts/eas-build-env.sh <EAS environment> <output file>
# Exit 0: <output file> holds the environment (eas env:pull) and no feature switch is hidden.
# Exit 1: anything else. No pipeline can hide a failure: pipefail is set, and each eas call is checked on its own.
#
# Why the second check: `eas env:pull` writes a variable with "secret" visibility as a comment
# (`# NAME=***** (secret)`, eas-cli 27.11 commands/env/pull.js), so a switch stored that way would read as off and its
# routes would not be required. `eas env:list --format short` prints every variable of the scope, secret ones included,
# as `NAME=*****…` (commands/env/list.js, utils/variableUtils.js formatVariableValue). So: a switch NAME listed there but
# not assigned in the pulled file stops the build. The listing format is checked line by line (as eas-app-env.sh does);
# any other shape stops the build rather than being guessed at. Values are never printed.
set -euo pipefail
EAS_ENV="${1:?EAS environment}"; OUT="${2:?output file}"
SWITCHES="EXPO_PUBLIC_FEE_PAYMENTS EXPO_PUBLIC_APPLE_DELETION EXPO_PUBLIC_APPLE_TOKEN_CAPTURE"
die() { echo "::error::$1 The API readiness check cannot know which features this build turns on; nothing was built."; exit 1; }

rm -f "$OUT"
if ! eas env:pull "$EAS_ENV" --path "$OUT" --non-interactive >/dev/null 2>&1; then die "Could not read the EAS environment '$EAS_ENV' (eas env:pull failed)."; fi
[ -f "$OUT" ] || die "eas env:pull wrote no file for '$EAS_ENV'."

names=""
for scope in project account; do
  if ! listing=$(NO_COLOR=1 FORCE_COLOR=0 eas env:list "$EAS_ENV" --scope "$scope" --format short 2>/dev/null); then
    die "Could not list the $scope variables of '$EAS_ENV' (eas env:list failed)."
  fi
  plain=$(printf '%s\n' "$listing" | sed -E 's/\x1b\[[0-9;]*m//g')
  printf '%s\n' "$plain" | grep -qixF "Environment: $EAS_ENV" || die "The $scope listing of '$EAS_ENV' is not in the expected format (no 'Environment:' line)."
  bad=$(printf '%s\n' "$plain" | grep -vE '^[[:space:]]*$' | grep -vixF "Environment: $EAS_ENV" \
        | grep -vxF "No variables found for this environment." | grep -cvE '^[A-Za-z_][A-Za-z0-9_]*=' || true)
  [ "$bad" = 0 ] || die "The $scope listing of '$EAS_ENV' has $bad line(s) that are not NAME=value."
  names="$names $(printf '%s\n' "$plain" | sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1/p' | tr '\n' ' ')"
done

for s in $SWITCHES; do
  case " $names " in
    *" $s "*) grep -qE "^[[:space:]]*$s[[:space:]]*=" "$OUT" || die "$s exists in '$EAS_ENV' but cannot be read here (secret visibility?). Make it plain text or sensitive." ;;
  esac
done
echo "EAS environment '$EAS_ENV' read; feature switches readable."
