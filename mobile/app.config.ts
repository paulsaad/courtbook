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

// Expo project separation (Main's EXPO-SEPARATION-PLAN-10DEC step 2; Aux, 8 Dec; NOT ACTIVE until Paul's P-16 and the
// new project exists). The staging variant moves to its own Expo project only when MATCHSLOT_STAGING_EAS_PROJECT_ID is
// set (EAS "development"/"preview" environments of the NEW project). Production keeps app.json's project and update URL.
// A crossed pair (the production id given as staging's, a malformed id, or the id set for a production build) stops
// the build, like the Firebase cross-environment check.
const PRODUCTION_PROJECT_ID = "e55084d2-3e65-4c58-aa2e-5529dcafc77f";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function stagingProject(env: Record<string, string | undefined>): { projectId: string; updatesUrl: string } | null {
  const id = env.MATCHSLOT_STAGING_EAS_PROJECT_ID;
  if (!id) return null;
  if (env.APP_VARIANT !== "staging") throw new Error("MATCHSLOT_STAGING_EAS_PROJECT_ID is set for a non-staging build: refusing (a production build must stay on its own project)");
  if (!UUID_RE.test(id)) throw new Error("MATCHSLOT_STAGING_EAS_PROJECT_ID is not a project id");
  if (id === PRODUCTION_PROJECT_ID) throw new Error("MATCHSLOT_STAGING_EAS_PROJECT_ID is the PRODUCTION project: refusing");
  return { projectId: id, updatesUrl: `https://u.expo.dev/${id}` };
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const split = stagingProject(process.env);
  const base = (process.env.E2E_BUILD === "1"
    ? { ...config, updates: { ...config.updates, enabled: false } }
    : config) as ExpoConfig;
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
    ...(split ? { extra: { ...base.extra, eas: { ...(base.extra as { eas?: object } | undefined)?.eas, projectId: split.projectId } }, updates: { ...base.updates, url: split.updatesUrl } } : {}),
  });
};
