#!/usr/bin/env bash
# Proves that emulator-only test entry points are NOT in a release JavaScript bundle, on the real production export
# (`expo export:embed --dev false`, as an EAS release build runs it). Positive control: the same export with
# EXPO_PUBLIC_E2E=1 MUST contain the markers, so a marker that silently stopped matching is caught.
# --reset-cache on every export: Metro's transform cache is not keyed on EXPO_PUBLIC_* values, so a cached release
# transform would otherwise be reused for the E2E export (seen on 7 Dec: the positive control caught it).
#   bash scripts/check-release-excludes.sh            (from mobile/; offline; writes only to a temp folder)
set -u
cd "$(dirname "$0")/.."
here=$(pwd); nm=$(cd node_modules && pwd -P)
# the copy sits next to the real node_modules and gets real directories (hard links): expo-router finds app/ relative
# to its own files, so a SYMLINKED node_modules would make it bundle the other checkout's screens (seen on 7 Dec)
work=$(mktemp -d -p "$(dirname "$nm")" .release-excludes.XXXXXX); trap 'rm -rf "$work"' EXIT
# strings that exist only in the diagnostics modules (testIDs and the injection API)
MARKERS=("push-diag-panel" "push-diag-state" "injectReceived" "Push diagnostics (synthetic")
tar --exclude=./node_modules --exclude=./ios --exclude=./android --exclude='./.release-excludes.*' -cf - . | tar -C "$work" -xf -
cp -al "$nm" "$work/node_modules" 2>/dev/null || cp -a "$nm" "$work/node_modules"
fails=0
bundle() { # $1 platform, $2 E2E value ("" = unset)
  local out="$work/out-$1-${2:-release}"; mkdir -p "$out"
  (cd "$work" && env -u EXPO_PUBLIC_E2E ${2:+EXPO_PUBLIC_E2E=$2} CI=1 EXPO_OFFLINE=1 npx expo export:embed --eager --platform "$1" --dev false --reset-cache \
    --entry-file node_modules/expo-router/entry.js --bundle-output "$out/main.bundle" --assets-dest "$out" >"$out.log" 2>&1) \
    || { echo "FAIL  export $1 ${2:-release} (log: tail below)"; tail -5 "$out.log"; fails=$((fails+1)); return 1; }
  echo "$out/main.bundle"
}
for platform in android ios; do
  rel=$(bundle $platform "") || continue
  e2e=$(bundle $platform 1) || continue
  for m in "${MARKERS[@]}"; do
    if grep -qF "$m" "$rel"; then echo "FAIL  $platform release bundle contains '$m'"; fails=$((fails+1)); else echo "ok    $platform release bundle: no '$m'"; fi
    if grep -qF "$m" "$e2e"; then echo "ok    $platform e2e bundle (control): has '$m'"; else echo "FAIL  $platform e2e bundle lacks '$m': the marker no longer proves anything"; fails=$((fails+1)); fi
  done
done
[ $fails = 0 ] && echo "RESULT: PASS" || { echo "RESULT: FAIL ($fails)"; exit 1; }
