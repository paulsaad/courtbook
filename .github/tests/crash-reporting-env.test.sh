#!/usr/bin/env bash
# Local test of .github/scripts/crash-reporting-env.sh with a stateful fake `eas` (no network, no account).
#   bash .github/tests/crash-reporting-env.test.sh
# Protects:
#  - live and pilot crash reporting stays OFF unless LIVE_CRASH_REPORTING is exactly "on" (and a DSN exists);
#  - "off" removes a DSN left in the live environment, and the run FAILS unless the removal is confirmed by listing
#    again (review 5 Dec: a delete that fails silently, a listing that fails, or a DSN left at account scope);
#  - verify mode (the update workflow's "check") never calls env:set or env:delete, and fails on a wrong state;
#  - staging is unchanged (on with the secret).
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"
cat > "$work/bin/eas" <<'FAKE'
#!/usr/bin/env bash
# State: $STATE/<env>.<scope> holds NAME lines. DELETE_NOOP: delete "succeeds" but removes nothing. LIST_FAILS: list fails.
echo "$*" >> "$CALLS"
envn=$2
case "$1" in
  env:set)    name=$(echo "$@" | sed -nE 's/.*--name ([^ ]+).*/\1/p'); f="$STATE/$envn.project"; touch "$f"
              grep -qxF "$name" "$f" || echo "$name" >> "$f" ;;
  env:delete) name=$(echo "$@" | sed -nE 's/.*--variable-name ([^ ]+).*/\1/p'); f="$STATE/$envn.project"
              [ -n "${DELETE_NOOP:-}" ] && exit 0
              grep -qxF "$name" "$f" 2>/dev/null || exit 1; grep -vxF "$name" "$f" > "$f.t"; mv "$f.t" "$f" ;;
  env:list)   [ -n "${LIST_FAILS:-}" ] && exit 1
              scope=$(echo "$@" | sed -nE 's/.*--scope ([a-z]+).*/\1/p')
              printf '\033[1mEnvironment: %s\033[0m\n' "$envn"
              f="$STATE/$envn.$scope"; if [ -s "$f" ]; then sed 's/$/=x/' "$f"; else echo "No variables found for this environment."; fi ;;
  *) exit 2 ;;
esac
FAKE
chmod +x "$work/bin/eas"
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1  [got: $2 | want: $3]"; cat "$work/out"; fi; }
fresh() { rm -rf "$work/st"; mkdir -p "$work/st"; : > "$work/calls"; }
has() { grep -qxF EXPO_PUBLIC_SENTRY_DSN "$work/st/$1.$2" 2>/dev/null && echo yes || echo no; }
run() { # app env dsn flag [mode] ; extra env via EXTRA
  env ${EXTRA:-} CALLS="$work/calls" STATE="$work/st" PATH="$work/bin:$PATH" SENTRY_DSN="$3" LIVE_CRASH_REPORTING="$4" \
    EAS_APP_ENV_MODE="${5:-apply}" bash "$here/scripts/crash-reporting-env.sh" "$1" "$2" > "$work/out" 2>&1; echo $?
}
mut() { grep -cE "^env:(set|delete)" "$work/calls"; }
DSN=https://k@o.ingest.sentry.io/1

for app in live pilot; do
  env=$([ $app = live ] && echo preview || echo production)
  for flag in "" off On "on " yes 1 true; do
    fresh; echo EXPO_PUBLIC_SENTRY_DSN > "$work/st/$env.project"     # a DSN left from earlier
    rc=$(run $app $env $DSN "$flag")
    check "$app, flag='$flag': exit 0, DSN removed and confirmed gone" "$rc/$(has $env project)" "0/no"
    check "$app, flag='$flag': says off" "$(grep -c 'Crash reporting: off' "$work/out")" 1
  done
  fresh; rc=$(run $app $env $DSN on)
  check "$app, on + DSN: set in $env and confirmed" "$rc/$(has $env project)/$(grep -c "on for the $app app" "$work/out")" "0/yes/1"
  fresh; rc=$(run $app $env "" on)
  check "$app, on but no DSN secret: off, exit 0" "$rc/$(has $env project)/$(grep -c 'no SENTRY_DSN secret' "$work/out")" "0/no/1"

  # fail closed
  fresh; echo EXPO_PUBLIC_SENTRY_DSN > "$work/st/$env.project"
  rc=$(EXTRA="DELETE_NOOP=1" run $app $env $DSN "")
  check "$app: delete reports success but the DSN is still there → run FAILS" "$rc/$(grep -c 'still has EXPO_PUBLIC_SENTRY_DSN' "$work/out")" "1/1"
  fresh; rc=$(EXTRA="LIST_FAILS=1" run $app $env $DSN "")
  check "$app: the confirming listing fails → run FAILS (off never assumed)" "$rc/$(grep -c 'Could not confirm' "$work/out")" "1/1"
  fresh; echo EXPO_PUBLIC_SENTRY_DSN > "$work/st/$env.account"
  rc=$(run $app $env $DSN "")
  check "$app: a DSN at account scope (not removable here) → run FAILS" "$rc" 1

  # verify mode: no mutation, ever
  fresh; rc=$(run $app $env $DSN "" verify)
  check "$app verify, off and absent: ok, nothing changed" "$rc/$(mut)" "0/0"
  fresh; echo EXPO_PUBLIC_SENTRY_DSN > "$work/st/$env.project"; rc=$(run $app $env $DSN "" verify)
  check "$app verify, off but a DSN is there: FAILS, nothing changed (not removed)" "$rc/$(mut)/$(has $env project)" "1/0/yes"
  fresh; rc=$(run $app $env $DSN on verify)
  check "$app verify, on but not set: FAILS, nothing changed" "$rc/$(mut)" "1/0"
done

fresh; rc=$(run staging development $DSN "")
check "staging with the secret: on and confirmed (unchanged), whatever the live flag" "$rc/$(has development project)" "0/yes"
fresh; rc=$(run staging development "" on)
check "staging without the secret: off, nothing set" "$rc/$(mut)/$(grep -c 'off (no SENTRY_DSN secret)' "$work/out")" "0/0/1"
fresh; echo EXPO_PUBLIC_SENTRY_DSN > "$work/st/development.project"; rc=$(run staging development $DSN "" verify)
check "staging verify with the DSN present: ok, nothing changed" "$rc/$(mut)" "0/0"
fresh; rc=$(run staging development $DSN "" verify)
check "staging verify, DSN missing: FAILS, nothing changed" "$rc/$(mut)" "1/0"
fresh; rc=$(run staging development $DSN "" bogus)
check "unknown mode: FAILS" "$rc" 1

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
