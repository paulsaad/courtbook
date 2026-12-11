import type { ConfigContext, ExpoConfig } from "expo/config";

// Internal staging identifier ("STG" on charcoal; scripts/staging-artwork.py), approved by Paul 25 Nov: it keeps the
// staging app impossible to confuse with MatchSlot on the home screen. Live builds use the official MatchSlot artwork
// named in app.json (brand/exports.py). Which exact files may ship is pinned in assets/artwork-approvals.json
// (check-store-artwork.mjs).
const STAGING_ASSETS = {
  icon: "./assets/staging/icon.png",
  adaptiveIcon: {
    backgroundColor: "#1F2328",
    foregroundImage: "./assets/staging/android-icon-foreground.png",
    backgroundImage: "./assets/staging/android-icon-background.png",
    monochromeImage: "./assets/staging/android-icon-monochrome.png",
  },
  splashImage: "./assets/staging/splash-icon.png",
  splashBackground: "#1F2328",
  splashWidth: 160,   // as approved (25 Nov); the live splash is wider
} as const;

// Android push: the Firebase client file for THIS app only (config/firebase.js). Outside EAS builds a missing file
// means no Firebase; inside an EAS Android build a missing, wrong or cross-environment file stops the build.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveAndroidFirebase } = require("./config/firebase") as typeof import("./config/firebase");

// WS2: the Android map key, from the EAS environment only (config/mapsKey.js); none means list only on Android
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveAndroidMapsKey } = require("./config/mapsKey") as typeof import("./config/mapsKey");
function withMapsKey(cfg: ExpoConfig): ExpoConfig {
  const apiKey = resolveAndroidMapsKey(process.env);
  if (!apiKey) return cfg;
  // Expo strips android.config from the configuration the app can read at runtime, so the app is told by a flag
  // (never the key itself) that this binary carries one (lib/mapAvailability.ts)
  return { ...cfg, android: { ...cfg.android, config: { ...cfg.android?.config, googleMaps: { apiKey } } }, extra: { ...cfg.extra, androidMap: true } };
}

function withFirebase(cfg: ExpoConfig): ExpoConfig {
  const { googleServicesFile } = resolveAndroidFirebase(process.env);
  if (!googleServicesFile) return cfg;
  return { ...cfg, android: { ...cfg.android, googleServicesFile } };
}

type PluginEntry = NonNullable<ExpoConfig["plugins"]>[number];

function stagingSplash(plugins: ExpoConfig["plugins"]): ExpoConfig["plugins"] {
  return (plugins ?? []).map((p: PluginEntry): PluginEntry => {
    if (!Array.isArray(p) || p[0] !== "expo-splash-screen") return p;
    const opts = (p[1] ?? {}) as Record<string, unknown>;
    // every platform override goes too: staging never shows a live splash image (the Android one is set separately)
    const { android: _a, ios: _i, dark: _d, ...rest } = opts;
    return [
      "expo-splash-screen",
      { ...rest, image: STAGING_ASSETS.splashImage, backgroundColor: STAGING_ASSETS.splashBackground, imageWidth: STAGING_ASSETS.splashWidth },
    ];
  });
}

// G4 in code: a distributed EAS build with a forbidden switch, the wrong app for its profile, or the other app's
// database stops here (config/buildGuard.js). Local runs are unaffected.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkBuildEnv, checkResolvedConfig } = require("./config/buildGuard") as typeof import("./config/buildGuard");

export default ({ config }: ConfigContext): ExpoConfig => {
  checkBuildEnv(process.env);
  const out = resolve(config);
  checkResolvedConfig(out, process.env);   // identifiers, version and runtime of a distributed build
  return out;
};

function resolve(config: ConfigContext["config"]): ExpoConfig {
  const base = (process.env.E2E_BUILD === "1"
    ? { ...config, updates: { ...config.updates, enabled: false } }
    : config) as ExpoConfig;
  if (process.env.APP_VARIANT !== "staging") return withMapsKey(withFirebase(base));
  return withMapsKey(withFirebase({
    ...base,
    name: "MatchSlot Staging",
    scheme: "matchslot-staging",
    icon: STAGING_ASSETS.icon,
    ios: { ...base.ios, bundleIdentifier: "app.matchslot.mobile.staging" },
    android: {
      ...base.android,
      package: "app.matchslot.mobile.staging",
      adaptiveIcon: { ...STAGING_ASSETS.adaptiveIcon },
    },
    plugins: stagingSplash(base.plugins),
  }));
}
