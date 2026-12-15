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
MARKERS=("push-diag-panel" "push-diag-state" "injectReceived" "Push diagnostics (synthetic"
  # review 10 Dec: the club workspace's sample club (lib/desk/sample.ts: its court ids, a court name, its banner) and
  # the toggle to it; never in a release bundle (lib/desk/sampleBundle.ts)
  "5ac00003-0000-4000-8000-000000000003" "Padel 3 (Panoramic)" "not a real club" "Use the real server" "Open the sample club"
  # 11 Dec WS6: the emulator screenshot sample games (lib/e2eGamesData.ts), found shipped in release bundles
  "e2e-club")
tar --exclude=./node_modules --exclude=./ios --exclude=./android --exclude='./.release-excludes.*' -cf - . | tar -C "$work" -xf -
cp -al "$nm" "$work/node_modules" 2>/dev/null || cp -a "$nm" "$work/node_modules"
fails=0
bundle() { # $1 platform, $2 E2E value ("" = unset)
  local out="$work/out-$1-${2:-release}"; mkdir -p "$out"
  (cd "$work" && env -u EXPO_PUBLIC_E2E -u EXPO_PUBLIC_PUSH ${2:+EXPO_PUBLIC_E2E=$2} CI=1 EXPO_OFFLINE=1 npx expo export:embed --eager --platform "$1" --dev false --minify true --reset-cache \
    --entry-file node_modules/expo-router/entry.js --bundle-output "$out/main.bundle" --sourcemap-output "$out/main.map" --assets-dest "$out" >"$out.log" 2>&1) \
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
  # 11 Dec WS6: which of the app's own MODULES are in the bundle (from the source map, not from strings): the emulator
  # and sample modules must be absent from the release and present in the emulator bundle (control). Minified, as the
  # shipped Hermes bytecode carries no comments; strings stay, so the string markers above still apply.
  mods() { python3 -c "import json,sys; m=json.load(open(sys.argv[1])); print('\n'.join(s for sec in m.get('sections',[{'map':m}]) for s in sec['map'].get('sources',[]) if 'node_modules' not in s))" "$1"; }
  relmods=$(mods "${rel%main.bundle}main.map" | tr -d '\000'); e2emods=$(mods "${e2e%main.bundle}main.map" | tr -d '\000')
  for mod in lib/desk/sample.ts lib/e2eGamesData.ts components/PushDiagnosticsPanel.tsx lib/push/diagnostics.ts; do
    if echo "$relmods" | grep -q "/$mod$"; then echo "FAIL  $platform release bundle includes module $mod"; fails=$((fails+1)); else echo "ok    $platform release bundle: module $mod not bundled"; fi
    if echo "$e2emods" | grep -q "/$mod$"; then echo "ok    $platform e2e bundle (control): module $mod bundled"; else echo "FAIL  $platform e2e bundle lacks module $mod: the module check no longer proves anything"; fails=$((fails+1)); fi
  done
  for mod in __tests__/ /e2e/ /supabase/ /docs/ /scripts/ fixture; do
    if echo "$relmods" | grep -q "$mod"; then echo "FAIL  $platform release bundle includes a module under $mod"; fails=$((fails+1)); else echo "ok    $platform release bundle: nothing under $mod"; fi
  done
  # private operational material and test identities: never in a release bundle (strings, after minification)
  for pat in 'postgres://' 'postgresql://' 'STAGING_DEVICE_PASSWORD' 'EXPO_TOKEN' 'dfx-080' 'Device Desk Club' 'AUTHORIZATION-REGISTER' 'SUPABASE_SERVICE_ROLE' 'courtbook.test' 'matchslot.test'; do
    if grep -qF -- "$pat" "$rel"; then echo "FAIL  $platform release bundle contains '$pat'"; fails=$((fails+1)); else echo "ok    $platform release bundle: no '$pat'"; fi
  done
  # assets: images and fonts only (no SQL, documents, keys or JSON data shipped as assets)
  bad=$(find "${rel%/main.bundle}" -type f ! -name main.bundle ! -name main.map | grep -vE '\.(png|jpg|jpeg|webp|gif|ttf|otf|xml)$' | sed "s|${rel%/main.bundle}/||" | head -5)
  if [ -n "$bad" ]; then echo "FAIL  $platform release assets include non-media files: $bad"; fails=$((fails+1)); else echo "ok    $platform release assets: media and fonts only"; fi
  # WS11 (overnight 7→8 Dec): no credential in a release bundle. PEM keys, service-account JSON, a Stripe-style live
  # key, an APNs .p8 marker; and every JWT in the bundle decoded: only the public anon key may be there. Values are
  # never printed, only what kind of thing was found.
  for pat in '-----BEGIN' '"type":"service_''account"' '"private_key"' 'sk_live_' 'AuthKey_'; do
    if grep -qF -- "$pat" "$rel"; then echo "FAIL  $platform release bundle contains a credential marker ($pat)"; fails=$((fails+1)); else echo "ok    $platform release bundle: no '$pat'"; fi
  done
  roles=$(grep -oE 'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}' "$rel" | sort -u | while read -r j; do
    p=$(echo "$j" | cut -d. -f2 | tr '_-' '/+'); while [ $(( ${#p} % 4 )) -ne 0 ]; do p="$p="; done
    echo "$p" | base64 -d 2>/dev/null | python3 -c "import json,sys; print(json.load(sys.stdin).get('role','?'))" 2>/dev/null || echo unreadable
  done | sort | uniq -c | tr '\n' ' ')
  if echo "$roles" | grep -qvE '^\s*$' && echo "$roles" | grep -qE 'service_role|supabase_admin|unreadable'; then echo "FAIL  $platform release bundle carries a non-public JWT (roles: $roles)"; fails=$((fails+1));
  else echo "ok    $platform release bundle: JWTs present only with public roles (${roles:-none})"; fi
done
# 0.8.0 core: push OFF (lib/push/switch). No build profile, env file or workflow may turn it on without a decision.
if grep -RIl --exclude-dir=node_modules -E 'EXPO_PUBLIC_PUSH' eas.json .env* ../.github/workflows 2>/dev/null | grep -q .; then
  echo "FAIL  EXPO_PUBLIC_PUSH is set by a build profile, env file or workflow (push must stay OFF for 0.8.0 core)"; fails=$((fails+1))
else echo "ok    push OFF: no build profile, env file or workflow sets EXPO_PUBLIC_PUSH"; fi
# 0.9.0 (Paul, 13 Dec): profile photo uploads OFF until staging qualification and his activation (lib/photoSwitch)
if grep -RIl --exclude-dir=node_modules -E 'EXPO_PUBLIC_PHOTO_UPLOADS' eas.json .env* ../.github/workflows 2>/dev/null | grep -q .; then
  echo "FAIL  EXPO_PUBLIC_PHOTO_UPLOADS is set by a build profile, env file or workflow (photo uploads stay OFF until activation)"; fails=$((fails+1))
else echo "ok    photo uploads OFF: no build profile, env file or workflow sets EXPO_PUBLIC_PHOTO_UPLOADS"; fi
[ $fails = 0 ] && echo "RESULT: PASS" || { echo "RESULT: FAIL ($fails)"; exit 1; }
