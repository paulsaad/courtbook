#!/usr/bin/env bash
# Crash reporting for one app's EAS environment (called by eas-app-env.sh, after its checks).
#   bash crash-reporting-env.sh <app> <eas environment>
#   EAS_APP_ENV_MODE=verify: change nothing; only confirm EAS already holds the expected state (the update workflow's
#   "check" action), and fail if it doesn't.
# Same Sentry project for every app; reports are told apart by environment ("production" / "staging"), which the app
# sets from its bundle ID. What the app sends is the same everywhere (lib/crash.ts, M5 review): no default personal
# data, no sessions or installation id, no automatic breadcrumbs, network capture, screenshots or view hierarchy, no
# performance tracing, and an allowlist scrubber on every event.
#
# staging: on whenever the SENTRY_DSN secret exists (as before).
# live, pilot: OFF unless the repository variable LIVE_CRASH_REPORTING is exactly "on" (Paul's decision; default off).
#   Off also removes a DSN left in that EAS environment, so switching the variable off and building again turns it off.
#   Source maps stay staging-only here (eas-app-env.sh).
#
# Fail closed (review 5 Dec): after any change the environment is listed again (project and account scope) and the
# run stops unless EXPO_PUBLIC_SENTRY_DSN is present exactly when it should be. A listing that fails, or a format that
# can't be read, also stops the run: "off" is never assumed.
set -u
app=$1; env=$2
mode=${EAS_APP_ENV_MODE:-apply}
NAME=EXPO_PUBLIC_SENTRY_DSN

fail() { echo "::error::$1 Nothing was built or published."; exit 1; }

# 0 = present, 1 = absent, 2 = could not tell. Names only: values are never printed.
dsn_state() {
  local scope listing plain found=1
  for scope in project account; do
    listing=$(NO_COLOR=1 FORCE_COLOR=0 eas env:list "$env" --scope "$scope" --format short 2>/dev/null) || return 2
    plain=$(printf '%s\n' "$listing" | sed -E 's/\x1b\[[0-9;]*m//g')
    printf '%s\n' "$plain" | grep -qxF "Environment: $env" || return 2
    if printf '%s\n' "$plain" | grep -qE "^$NAME="; then found=0; fi
  done
  return $found
}

if [ "$app" = live ] || [ "$app" = pilot ]; then
  if [ "${LIVE_CRASH_REPORTING:-}" = on ] && [ -n "${SENTRY_DSN:-}" ]; then want=present; why="LIVE_CRASH_REPORTING=on"
  elif [ "${LIVE_CRASH_REPORTING:-}" = on ]; then want=absent; why="LIVE_CRASH_REPORTING=on but no SENTRY_DSN secret"
  else want=absent; why="not switched on: repository variable LIVE_CRASH_REPORTING is not \"on\""; fi
elif [ -n "${SENTRY_DSN:-}" ]; then want=present; why="DSN from the SENTRY_DSN secret"
else want=absent; why="no SENTRY_DSN secret"; fi

if [ "$mode" = apply ]; then
  if [ "$want" = present ]; then
    eas env:set "$env" --name "$NAME" --value "$SENTRY_DSN" --visibility plaintext --non-interactive >/dev/null \
      || fail "Could not set crash reporting in EAS environment '$env'."
  elif [ "$app" = live ] || [ "$app" = pilot ]; then
    # absent wanted: remove it if it is there (deleting a variable that doesn't exist fails, so the result is what counts)
    eas env:delete "$env" --variable-name "$NAME" --non-interactive >/dev/null 2>&1 || true
  fi
elif [ "$mode" != verify ]; then
  fail "EAS_APP_ENV_MODE must be apply or verify."
fi

# Confirm the state, whatever the mode. Staging without a secret is left as it is (unchanged behaviour), so only the
# live and pilot "absent" and every "present" are enforced.
dsn_state; s=$?
if [ "$s" -eq 2 ]; then fail "Could not confirm the crash-reporting setting of EAS environment '$env' (listing failed or unreadable)."; fi
if [ "$want" = present ] && [ "$s" -ne 0 ]; then fail "Crash reporting should be on in EAS environment '$env' ($why), but it isn't."; fi
if [ "$want" = absent ] && { [ "$app" = live ] || [ "$app" = pilot ]; } && [ "$s" -eq 0 ]; then
  fail "Crash reporting must be off for the $app app ($why), but EAS environment '$env' still has $NAME. Remove it in EAS."
fi

if [ "$want" = present ]; then
  if [ "$app" = staging ]; then echo "Crash reporting: on ($why)"; else echo "Crash reporting: on for the $app app ($why; privacy settings as staging)"; fi
else
  if [ "$app" = staging ]; then echo "Crash reporting: off ($why)"; else echo "Crash reporting: off for the $app app ($why)"; fi
fi
[ "$mode" = verify ] && echo "  (verified only; nothing in EAS was changed)"
exit 0
