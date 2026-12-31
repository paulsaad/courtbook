#!/usr/bin/env bash
# Local test of .github/scripts/eas-build-env.sh with a fake `eas` on PATH (no network, no Expo account).
# The fake's output mirrors eas-cli 27.11 (commands/env/list.js short format; env:pull writing a secret as a comment).
#   bash .github/tests/eas-build-env.test.sh
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"
cat > "$work/bin/eas" <<'FAKE'
#!/usr/bin/env bash
# Scenario files: $FAKE/pull (file contents; absent → pull fails), $FAKE/list-project, $FAKE/list-account
# (stdout; absent → list fails). An ANSI-bold name is printed as eas-cli does with colour on.
case "$1" in
  env:pull) [ -f "$FAKE/pull" ] || { echo "pull failed" >&2; exit 1; }
            out=""; while [ $# -gt 0 ]; do [ "$1" = --path ] && out=$2; shift; done; cp "$FAKE/pull" "$out" ;;
  env:list) scope=project; while [ $# -gt 0 ]; do [ "$1" = --scope ] && scope=$2; shift; done
            [ -f "$FAKE/list-$scope" ] || { echo "list failed" >&2; exit 1; }; cat "$FAKE/list-$scope" ;;
  *) exit 2 ;;
esac
FAKE
chmod +x "$work/bin/eas"
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1  [got: $2 | want: $3]"; cat "$work/out"; fi; }
scenario() { rm -rf "$work/f"; mkdir -p "$work/f"; }
run() { FAKE="$work/f" PATH="$work/bin:$PATH" bash "$here/scripts/eas-build-env.sh" development "$work/app.env" > "$work/out" 2>&1; echo $?; }
B=$'\e[1m'; R=$'\e[22m'

scenario
printf 'EXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\nEXPO_PUBLIC_FEE_PAYMENTS=1\n' > "$work/f/pull"
printf '\nEnvironment: development\n%sEXPO_PUBLIC_SUPABASE_URL%s=https://x.supabase.co\n%sEXPO_PUBLIC_FEE_PAYMENTS%s=1\n' "$B" "$R" "$B" "$R" > "$work/f/list-project"
printf '\nEnvironment: development\nNo variables found for this environment.\n' > "$work/f/list-account"
check "readable switch (project scope, coloured names): accepted" "$(run)" 0
check "  ...and the environment file is written" "$(grep -c '^EXPO_PUBLIC_FEE_PAYMENTS=1' "$work/app.env")" 1

# a switch with secret visibility: listed masked, pulled as a comment (eas-cli 27.11)
printf 'EXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\n# EXPO_PUBLIC_APPLE_TOKEN_CAPTURE=***** (secret)\n' > "$work/f/pull"
printf '\nEnvironment: development\nEXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\nEXPO_PUBLIC_APPLE_TOKEN_CAPTURE=***** (This is a secret env variable that can only be accessed on EAS builder and can%st be read in any UI. Learn more.)\n' "'" > "$work/f/list-project"
check "secret-visibility switch (project): refused" "$(run)" 1
check "  ...and named" "$(grep -c 'EXPO_PUBLIC_APPLE_TOKEN_CAPTURE exists' "$work/out")" 1

# the same, account scope
printf 'EXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\n# EXPO_PUBLIC_APPLE_DELETION=***** (secret)\n' > "$work/f/pull"
printf '\nEnvironment: development\nEXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\n' > "$work/f/list-project"
printf '\nEnvironment: development\nEXPO_PUBLIC_APPLE_DELETION=*****\n' > "$work/f/list-account"
check "secret-visibility switch (account scope): refused" "$(run)" 1

# a non-switch secret is fine (only the three switches matter)
printf 'EXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\n# SENTRY_AUTH_TOKEN=***** (secret)\n' > "$work/f/pull"
printf '\nEnvironment: development\nEXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\nSENTRY_AUTH_TOKEN=*****\n' > "$work/f/list-project"
printf '\nEnvironment: development\nNo variables found for this environment.\n' > "$work/f/list-account"
check "secret non-switch variable: accepted" "$(run)" 0

# command failures
rm -f "$work/f/pull"
check "env:pull fails: refused" "$(run)" 1
printf 'X=1\n' > "$work/f/pull"; rm -f "$work/f/list-project"
check "env:list (project) fails: refused" "$(run)" 1
printf '\nEnvironment: development\nX=1\n' > "$work/f/list-project"; rm -f "$work/f/list-account"
check "env:list (account) fails: refused" "$(run)" 1

# unexpected listing formats
printf '\nEnvironment: development\nNo variables found for this environment.\n' > "$work/f/list-account"
printf 'X=1\n' > "$work/f/list-project"
check "listing without its Environment line: refused" "$(run)" 1
printf '\nEnvironment: development\nVariables for this project:\nX | project | string\n' > "$work/f/list-project"
check "listing in the long format: refused" "$(run)" 1
printf '\nEnvironment: production\nX=1\n' > "$work/f/list-project"
check "listing for another environment: refused" "$(run)" 1

# a fake eas whose listing pipeline would have hidden the failure before (exit 1 after printing a valid listing)
cat > "$work/bin/eas" <<'FAKE2'
#!/usr/bin/env bash
case "$1" in
  env:pull) out=""; while [ $# -gt 0 ]; do [ "$1" = --path ] && out=$2; shift; done; echo X=1 > "$out" ;;
  env:list) printf '\nEnvironment: development\nX=1\n'; exit 1 ;;
esac
FAKE2
check "env:list prints a valid listing but exits 1: refused (no masking)" "$(run)" 1

echo "eas-build-env: $pass ok, $fail failed"
[ "$fail" = 0 ]
