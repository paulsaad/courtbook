// Android push configuration (Firebase client file, google-services.json) for the two MatchSlot apps.
//
// The file is CLIENT configuration (project ID, app ID, API key restricted to the app): not a secret, but kept out of
// the repository like every per-environment value. It reaches a build only as an EAS *file* environment variable:
//   staging app (APP_VARIANT=staging, EAS profile "staging", EAS environment "development"):
//       MATCHSLOT_FIREBASE_ANDROID_STAGING
//   live app (profiles "production" and "pilot", EAS environment "production"):
//       MATCHSLOT_FIREBASE_ANDROID_LIVE
// Each app reads ONLY its own variable name, so neither can fall back to the other's file even if both were set.
//
// The privileged FCM credential (the Firebase service-account key that SENDS pushes) is a different thing: it is
// uploaded with `eas credentials` and never enters a build. A service-account key given here is refused.
//
// Never prints file contents: messages name the variable, the field and the expected value only.
//
// Plain CommonJS so that app.config.ts, the preflight script (scripts/check-firebase.mjs) and jest share one copy.

const fs = require("node:fs");
const path = require("node:path");

const VARIANTS = {
  staging: { pkg: "app.matchslot.mobile.staging", envVar: "MATCHSLOT_FIREBASE_ANDROID_STAGING", easEnvironment: "development", profiles: ["staging"] },
  live: { pkg: "app.matchslot.mobile", envVar: "MATCHSLOT_FIREBASE_ANDROID_LIVE", easEnvironment: "production", profiles: ["production", "pilot"] },
};
// Profiles that never carry push configuration (development client, internal preview).
const NO_PUSH_PROFILES = ["development", "preview", "closedtest"];   // closedtest: push is off in the closed test (Paul 16 Dec)

const PROJECTS_FILE = path.join(__dirname, "firebase-projects.json");

class FirebaseConfigError extends Error {
  constructor(code, message) { super(message); this.name = "FirebaseConfigError"; this.code = code; }
}

// the closedtest profile is the live app whatever APP_VARIANT its (shared, staging) EAS environment holds
function variantOf(env) { return env.APP_VARIANT === "staging" && env.EAS_BUILD_PROFILE !== "closedtest" ? "staging" : "live"; }

function expectedProjects(file = PROJECTS_FILE) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const pick = (v) => (typeof v === "string" && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v) ? v : null);
  return { staging: pick(raw.staging), live: pick(raw.live) };
}

// Validates a client file for one app. Returns a summary without secrets; throws FirebaseConfigError otherwise.
function validateClientFile(filePath, variant, expectedProjectId) {
  const want = VARIANTS[variant];
  if (!want) throw new FirebaseConfigError("variant", `Unknown app variant "${variant}".`);
  if (!filePath) throw new FirebaseConfigError("missing", `${want.envVar} is not set: no Android push configuration for ${want.pkg}.`);
  let text;
  try { text = fs.readFileSync(filePath, "utf8"); }
  catch { throw new FirebaseConfigError("missing", `${want.envVar} points to a file that cannot be read.`); }
  let json;
  try { json = JSON.parse(text); }
  catch { throw new FirebaseConfigError("json", `${want.envVar}: the file is not valid JSON.`); }
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new FirebaseConfigError("json", `${want.envVar}: the file is not a JSON object.`);
  if (json.type === "service_account" || "private_key" in json) {
    throw new FirebaseConfigError("service-account",
      `${want.envVar}: this is a Firebase service-account key (the privileged FCM sending credential). It belongs in \`eas credentials\`, never in a build. Use google-services.json from Project settings → Your apps.`);
  }
  const projectId = json.project_info && json.project_info.project_id;
  if (typeof projectId !== "string" || !projectId) throw new FirebaseConfigError("shape", `${want.envVar}: project_info.project_id is missing; this is not a google-services.json.`);
  const clients = Array.isArray(json.client) ? json.client : null;
  if (!clients || clients.length === 0) throw new FirebaseConfigError("shape", `${want.envVar}: no Android client entry.`);
  const pkgs = clients.map((c) => c && c.client_info && c.client_info.android_client_info && c.client_info.android_client_info.package_name);
  if (pkgs.some((p) => typeof p !== "string")) throw new FirebaseConfigError("shape", `${want.envVar}: a client entry has no package name.`);
  if (!pkgs.includes(want.pkg)) {
    throw new FirebaseConfigError("package", `${want.envVar}: no client for ${want.pkg} (the file is for ${pkgs.join(", ")}).`);
  }
  // One Firebase project per app: a file that also serves another package (in particular the other MatchSlot app)
  // would let one environment's sending key reach the other's phones.
  if (pkgs.length !== 1) {
    throw new FirebaseConfigError("clients", `${want.envVar}: the file has ${pkgs.length} Android clients (${pkgs.join(", ")}); it must contain only ${want.pkg}.`);
  }
  if (expectedProjectId && projectId !== expectedProjectId) {
    throw new FirebaseConfigError("project", `${want.envVar}: Firebase project "${projectId}" is not the approved ${variant} project "${expectedProjectId}".`);
  }
  return { variant, pkg: want.pkg, projectId };
}

// Used by app.config.ts. Outside an EAS build (tests, local prebuild, Expo Go) a missing variable means "no Firebase"
// and the config is unchanged. Inside an EAS Android build every rule is enforced and a problem stops the build.
function resolveAndroidFirebase(env, opts = {}) {
  const variant = variantOf(env);
  const want = VARIANTS[variant];
  const inEas = env.EAS_BUILD === "true" || env.EAS_BUILD === "1";
  const platform = env.EAS_BUILD_PLATFORM || null;
  const profile = env.EAS_BUILD_PROFILE || null;
  const otherVar = VARIANTS[variant === "staging" ? "live" : "staging"].envVar;
  const file = env[want.envVar] || null;

  if (inEas && profile) {
    if (NO_PUSH_PROFILES.includes(profile)) {
      if (file) throw new FirebaseConfigError("profile", `EAS profile "${profile}" is not a push release profile; ${want.envVar} must not be set for it.`);
      return { googleServicesFile: undefined, variant, reason: "no-push-profile" };
    }
    const owner = Object.keys(VARIANTS).find((v) => VARIANTS[v].profiles.includes(profile));
    if (!owner) throw new FirebaseConfigError("profile", `EAS profile "${profile}" is not an authorized release profile.`);
    if (owner !== variant) throw new FirebaseConfigError("variant", `EAS profile "${profile}" builds the ${owner} app, but APP_VARIANT selects ${variant}.`);
  }
  if (inEas && platform === "android") {
    if (!file && env[otherVar]) {
      throw new FirebaseConfigError("cross", `${want.envVar} is not set, and ${otherVar} (the other app's file) is: refusing to build ${want.pkg} without its own push configuration.`);
    }
    const expected = (opts.expected || expectedProjects())[variant];
    if (!expected) throw new FirebaseConfigError("expected", `mobile/config/firebase-projects.json has no approved ${variant} Firebase project ID; add it before building ${want.pkg}.`);
    const root = opts.repoRoot || path.resolve(__dirname, "..", "..");
    if (file && path.resolve(file).startsWith(root + path.sep)) {
      throw new FirebaseConfigError("in-repo", `${want.envVar} points inside the repository; release builds take it from an EAS file variable only.`);
    }
    validateClientFile(file, variant, expected);
    return { googleServicesFile: file, variant, reason: "eas-android" };
  }
  // iOS never uses this file (APNs); the variable may still be present because EAS variables apply to both platforms.
  if (platform === "ios") return { googleServicesFile: undefined, variant, reason: "ios" };
  if (!file) return { googleServicesFile: undefined, variant, reason: "local-none" };
  // Local or iOS evaluation with a file present: validate it (package and shape) but don't require the project ID.
  const expected = (opts.expected || expectedProjects())[variant];
  validateClientFile(file, variant, expected);
  return { googleServicesFile: file, variant, reason: "local-file" };
}

module.exports = { VARIANTS, NO_PUSH_PROFILES, PROJECTS_FILE, FirebaseConfigError, variantOf, expectedProjects, validateClientFile, resolveAndroidFirebase };
