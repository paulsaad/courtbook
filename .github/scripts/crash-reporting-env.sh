#!/usr/bin/env bash
# Crash reporting for one app's EAS environment (called by eas-app-env.sh, after its checks).
#   bash crash-reporting-env.sh <app> <eas environment>
# Same Sentry project for every app; reports are told apart by environment ("production" / "staging"), which the app
# sets from its bundle ID. What the app sends is the same everywhere (lib/crash.ts, M5 review): no default personal
# data, no sessions or installation id, no automatic breadcrumbs, network capture, screenshots or view hierarchy, no
# performance tracing, and an allowlist scrubber on every event.
#
# staging: on whenever the SENTRY_DSN secret exists (as before).
# live, pilot: OFF unless the repository variable LIVE_CRASH_REPORTING is exactly "on" (Paul's decision; default off).
#   Off also removes a DSN left in that EAS environment, so switching the variable off and building again turns it off.
#   Source maps stay staging-only here (eas-app-env.sh); a live crash is still grouped and counted, with less readable
#   locations, until that is approved separately.
set -u
app=$1; env=$2
if [ "$app" = live ] || [ "$app" = pilot ]; then
  if [ "${LIVE_CRASH_REPORTING:-}" = on ] && [ -n "${SENTRY_DSN:-}" ]; then
    eas env:set "$env" --name EXPO_PUBLIC_SENTRY_DSN --value "$SENTRY_DSN" --visibility plaintext --non-interactive >/dev/null || exit 1
    echo "Crash reporting: on for the $app app (LIVE_CRASH_REPORTING=on; privacy settings as staging)"
  else
    eas env:delete "$env" --variable-name EXPO_PUBLIC_SENTRY_DSN --non-interactive >/dev/null 2>&1 || true
    if [ "${LIVE_CRASH_REPORTING:-}" = on ]; then echo "Crash reporting: off for the $app app (LIVE_CRASH_REPORTING=on but no SENTRY_DSN secret)"
    else echo "Crash reporting: off for the $app app (not switched on: repository variable LIVE_CRASH_REPORTING is not \"on\")"; fi
  fi
elif [ -n "${SENTRY_DSN:-}" ]; then
  eas env:set "$env" --name EXPO_PUBLIC_SENTRY_DSN --value "$SENTRY_DSN" --visibility plaintext --non-interactive >/dev/null || exit 1
  echo "Crash reporting: on (DSN from the SENTRY_DSN secret)"
else
  echo "Crash reporting: off (no SENTRY_DSN secret)"
fi
