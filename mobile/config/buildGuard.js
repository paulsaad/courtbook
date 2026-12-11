// Build-time guard for distributed builds (A1, 9 Dec; G4 enforced in code, not only by Paul's visual check).
//
// Inside an EAS build of a distributed profile (staging, pilot, production), refuse to resolve the app configuration if:
//   1. a switch that this release forbids is set (release/requirements.json "forbiddenBuildEnv"; for 0.8.0: push,
//      in-app payment, payment page hosts, the emulator-test switch and the local payment server), or
//   2. the profile and the app variant disagree (the staging profile must build the staging app, pilot and production
//      the live app), or
//   3. EXPO_PUBLIC_SUPABASE_URL is not the database of that app (staging app → staging project, live app → live project).
// A refused configuration stops the build before anything is compiled. Outside EAS builds (local development, tests,
// the release doctor) nothing is refused, so nothing local changes. Never prints values: names only.
// Plain CommonJS so that app.config.ts and jest share one copy.

const fs = require("node:fs");
const path = require("node:path");

const PROJECT_REF = { staging: "pwznauyioqykdwodwpvx", live: "lgujfbwunokobjxlvpuf" };
const PROFILE_APP = { staging: "staging", pilot: "live", production: "live" };

class BuildGuardError extends Error {
  constructor(message) { super(`MatchSlot build refused: ${message}`); this.name = "BuildGuardError"; }
}

function forbiddenFromRequirements(file = path.join(__dirname, "..", "release", "requirements.json")) {
  const req = JSON.parse(fs.readFileSync(file, "utf8"));
  const list = req.forbiddenBuildEnv;
  if (!Array.isArray(list) || list.some((k) => typeof k !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(k))) {
    throw new BuildGuardError(`release/requirements.json has no valid "forbiddenBuildEnv" list`);
  }
  return list;
}

/** Returns null (allowed) or throws BuildGuardError. `forbidden` defaults to this release's list. */
function checkBuildEnv(env, forbidden = forbiddenFromRequirements()) {
  if (env.EAS_BUILD !== "true" && env.EAS_BUILD !== "1") return null;
  const profile = env.EAS_BUILD_PROFILE ?? "";
  const app = PROFILE_APP[profile];
  if (!app) return null;   // development and preview builds are not distributed release builds
  const set = forbidden.filter((k) => (env[k] ?? "") !== "");
  if (set.length) throw new BuildGuardError(`profile ${profile} has ${set.join(", ")} set; this release forbids them in distributed builds (release/requirements.json).`);
  const variantApp = env.APP_VARIANT === "staging" ? "staging" : "live";
  if (variantApp !== app) throw new BuildGuardError(`profile ${profile} must build the ${app} app, but APP_VARIANT makes the ${variantApp} app.`);
  const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec((env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim());
  if (!m || m[1] !== PROJECT_REF[app]) {
    throw new BuildGuardError(`profile ${profile} (${app} app) needs EXPO_PUBLIC_SUPABASE_URL to be the ${app} project's address; it is ${m ? "another project's" : "missing or not a Supabase project address"}.`);
  }
  return null;
}

module.exports = { checkBuildEnv, forbiddenFromRequirements, BuildGuardError, PROJECT_REF };
