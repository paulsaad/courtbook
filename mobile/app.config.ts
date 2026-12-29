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
  // Android notification icon C, approved by Paul 13 Dec for both apps: the same image, kept as staging's own copy so
  // the staging app uses only assets/staging/ files (check-store-artwork.mjs)
  notificationIcon: "./assets/staging/notification-icon.png",
} as const;

// Android push: the Firebase client file for THIS app only (config/firebase.js). Outside EAS builds a missing file
// means no Firebase; inside an EAS Android build a missing, wrong or cross-environment file stops the build.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveAndroidFirebase } = require("./config/firebase") as typeof import("./config/firebase");

function withFirebase(cfg: ExpoConfig): ExpoConfig {
  const { googleServicesFile } = resolveAndroidFirebase(process.env);
  if (!googleServicesFile) return cfg;
  return { ...cfg, android: { ...cfg.android, googleServicesFile } };
}

type PluginEntry = NonNullable<ExpoConfig["plugins"]>[number];

function stagingSplash(plugins: ExpoConfig["plugins"]): ExpoConfig["plugins"] {
  return (plugins ?? []).map((p: PluginEntry): PluginEntry => {
    if (Array.isArray(p) && p[0] === "expo-notifications") {
      const o = (p[1] ?? {}) as Record<string, unknown>;
      return o.icon ? ["expo-notifications", { ...o, icon: STAGING_ASSETS.notificationIcon }] : p;
    }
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
  // closed test (Paul 16 Dec): its EAS environment is the staging app's ("development", which holds APP_VARIANT=staging);
  // the closedtest profile is the LIVE package whatever that variable says (config/buildGuard.js checks the result)
  if (process.env.EAS_BUILD_PROFILE === "closedtest") return withFirebase(closedTestPrivacy(base));
  if (process.env.APP_VARIANT !== "staging") return withFirebase(base);
  return withFirebase({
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
  });
}

/**
 * Closed test (Paul, 19 Dec): push is off on the closedtest channel (lib/push/switch.ts), so no push token or push
 * installation ID is collected, and MatchSlot does not associate any device ID with a user account. The only device IDs
 * that leave the phone are the expo-updates client ID (to Expo) and Sentry's installation ID (with a crash report), sent
 * without account data:
 * Device ID is declared NOT linked for this build only. Every other declaration is app.json's, unchanged.
 */
export function closedTestPrivacy(config: ExpoConfig): ExpoConfig {
  const m = config.ios?.privacyManifests;
  if (!m?.NSPrivacyCollectedDataTypes) throw new Error("closed test: app.json has no iOS privacy manifest");
  let found = 0;
  const types = m.NSPrivacyCollectedDataTypes.map((t) => {
    if (t.NSPrivacyCollectedDataType !== "NSPrivacyCollectedDataTypeDeviceID") return t;
    found++;
    return { ...t, NSPrivacyCollectedDataTypeLinked: false };
  });
  if (found !== 1) throw new Error(`closed test: expected one Device ID declaration, found ${found}`);
  return { ...config, ios: { ...config.ios, privacyManifests: { ...m, NSPrivacyCollectedDataTypes: types } } };
}
