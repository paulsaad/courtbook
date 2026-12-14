#!/usr/bin/env bash
# Web build of the app for SCREEN PREVIEWS against the LOCAL test API (never staging or live). The app's folder and its
# node_modules are left untouched: the build runs in a copy (/tmp/shots-app) whose node_modules links to the app's,
# plus react-native-web and Playwright in a separate tools folder (/tmp/rnw). A web build approximates the phone (web
# fonts, no native modules, no Dynamic Type): previews are for checking scenes and content, NOT store screenshots.
#   bash mobile/e2e/screens/build-web.sh        (from the repository root; needs the local API: e2e/db/build.sh)
set -eu
cd "$(dirname "$0")/../.."
APP=$PWD; S=${SHOTS_APP:-/tmp/shots-app}; TOOLS=${SHOTS_TOOLS:-/tmp/rnw}; OUT=${SHOTS_WEB:-/tmp/shots-web}
NM=$(readlink -f node_modules)
API=$(grep '^API_URL=' /tmp/courtbook-api/env | cut -d= -f2)
case "$API" in http://127.0.0.1:*) ;; *) echo "refusing: no local test API"; exit 2;; esac
[ -d "$TOOLS/node_modules/react-native-web" ] || (mkdir -p "$TOOLS" && cd "$TOOLS" && { [ -f package.json ] || npm init -y >/dev/null; } && npm i --no-audit --no-fund react-native-web@0.21 @expo/metro-runtime@~58 playwright-core@1 >/dev/null)
rm -rf "$S"; mkdir -p "$S/node_modules/@expo"
tar --exclude=./node_modules --exclude=./ios --exclude=./android --exclude=./e2e -cf - . | (cd "$S" && tar xf -)
# the two tools packages are linked from the tools folder below: never link the app's own copies first (linking into a
# symlinked directory would write inside the app's node_modules; seen 11 Dec, the stray links were removed)
for e in "$NM"/* "$NM"/.bin; do b=$(basename "$e"); case "$b" in @expo|react-native-web) ;; *) ln -s "$e" "$S/node_modules/$b";; esac; done
for e in "$NM"/@expo/*; do b=$(basename "$e"); [ "$b" = metro-runtime ] || ln -s "$e" "$S/node_modules/@expo/$b"; done
ln -s "$TOOLS/node_modules/react-native-web" "$S/node_modules/react-native-web"
ln -s "$TOOLS/node_modules/@expo/metro-runtime" "$S/node_modules/@expo/metro-runtime"
cat > "$S/metro.config.js" <<JS
// Preview build only: the app's Metro config; react-native-web from the tools folder; one React and React Native.
const path = require("node:path");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const config = getSentryExpoConfig(__dirname);
const SINGLE = new Set(["react", "react-dom", "react-native", "scheduler"]);
const up = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) => {
  const base = name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/");
  if (SINGLE.has(base)) return ctx.resolveRequest({ ...ctx, originModulePath: path.join(__dirname, "index.js") }, name, platform);
  return up ? up(ctx, name, platform) : ctx.resolveRequest(ctx, name, platform);
};
config.resolver.nodeModulesPaths = [path.join(__dirname, "node_modules"), "$TOOLS/node_modules"];
config.watchFolders = [...(config.watchFolders ?? []), "$TOOLS/node_modules", "$NM"];
module.exports = config;
JS
cat > "$S/lib/secureStorage.web.ts" <<'TS'
export const ChunkedSecureStore = {
  getItem: async (k: string) => globalThis.localStorage?.getItem(k) ?? null,
  setItem: async (k: string, v: string) => { globalThis.localStorage?.setItem(k, v); },
  removeItem: async (k: string) => { globalThis.localStorage?.removeItem(k); },
};
TS
# in this throwaway copy only: game actions and chat on, as in the staging and live builds (lib/gameActions.ts switches
# them on by database; a local address is neither). The app's own file is not touched.
sed -i 's|^export const GAME_WRITES_AVAILABLE = .*|export const GAME_WRITES_AVAILABLE = true; // preview build only|' "$S/lib/gameActions.ts"
grep -q "preview build only" "$S/lib/gameActions.ts" || { echo "preview switch not applied"; exit 2; }
rm -rf "$OUT"
# the anon key is a placeholder: the preview runner (shoot.mjs) signs every request with this run's local test tokens
(cd "$S" && CI=1 EXPO_PUBLIC_SUPABASE_URL="$API" EXPO_PUBLIC_SUPABASE_ANON_KEY=preview-anon npx expo export --clear --platform web --output-dir "$OUT" >/dev/null)   # --clear: two copies at one path share the transform cache (8 Dec: a stale screen was built)
echo "web preview build: $OUT (API $API)"
