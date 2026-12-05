#!/usr/bin/env bash
# Local test of .github/scripts/crash-reporting-env.sh with a fake `eas` that records its calls (no network, no account).
#   bash .github/tests/crash-reporting-env.test.sh
# Protects: live and pilot crash reporting stays OFF unless LIVE_CRASH_REPORTING is exactly "on" (and a DSN exists);
# "off" removes a DSN left in the live environment; staging is unchanged (on with the secret).
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"
printf '#!/usr/bin/env bash\necho "$*" >> "$CALLS"\n' > "$work/bin/eas"; chmod +x "$work/bin/eas"
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1  [got: $2 | want: $3]"; fi; }
run() { # app env dsn live_flag
  : > "$work/calls"
  CALLS="$work/calls" PATH="$work/bin:$PATH" SENTRY_DSN="$3" LIVE_CRASH_REPORTING="$4" \
    bash "$here/scripts/crash-reporting-env.sh" "$1" "$2" > "$work/out" 2>&1; echo $? > "$work/rc"
}
sets() { grep -c "^env:set .* --name EXPO_PUBLIC_SENTRY_DSN" "$work/calls"; }
dels() { grep -c "^env:delete .* --variable-name EXPO_PUBLIC_SENTRY_DSN" "$work/calls"; }

for app in live pilot; do
  env=$([ $app = live ] && echo preview || echo production)
  for flag in "" off On "on " yes 1 true; do
    run $app $env https://k@o.ingest.sentry.io/1 "$flag"
    check "$app, LIVE_CRASH_REPORTING='$flag': no DSN set" "$(sets)" 0
    check "$app, LIVE_CRASH_REPORTING='$flag': a left-over DSN is removed" "$(dels)" 1
    check "$app, LIVE_CRASH_REPORTING='$flag': says off" "$(grep -c 'Crash reporting: off' "$work/out")" 1
  done
  run $app $env https://k@o.ingest.sentry.io/1 on
  check "$app, on + DSN: DSN set in its own environment ($env)" "$(grep -c "^env:set $env --name EXPO_PUBLIC_SENTRY_DSN" "$work/calls")" 1
  check "$app, on + DSN: nothing removed" "$(dels)" 0
  check "$app, on + DSN: says on" "$(grep -c "Crash reporting: on for the $app app" "$work/out")" 1
  run $app $env "" on
  check "$app, on but no DSN secret: nothing set, removed, says why" "$(sets)/$(dels)/$(grep -c 'no SENTRY_DSN secret' "$work/out")" "0/1/1"
done

run staging development https://k@o.ingest.sentry.io/1 ""
check "staging with the secret: on (unchanged), whatever the live flag" "$(grep -c '^env:set development --name EXPO_PUBLIC_SENTRY_DSN' "$work/calls")" 1
run staging development "" on
check "staging without the secret: off, nothing set" "$(sets)/$(grep -c 'off (no SENTRY_DSN secret)' "$work/out")" "0/1"
check "exit code 0" "$(cat "$work/rc")" 0

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
