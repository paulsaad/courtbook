// Build-time guard for distributed builds (A1, 9 Dec; G4 enforced in code, not only by Paul's visual check).
//
// Inside an EAS build of a distributed profile (staging, pilot, production), refuse to resolve the app configuration if:
//   1. a switch that this release forbids is set (release/requirements.json "forbiddenBuildEnv"; for 0.8.0: push,
//      in-app payment, payment page hosts, the emulator-test switch and the local payment server), or
//   2. the profile and the app variant disagree (the staging profile must build the staging app, pilot and production
//      the live app), or
//   3. EXPO_PUBLIC_SUPABASE_URL is not the database of that app (staging app → staging project, live app → live project).
//   4. (WS3, 10 Dec) the emulator build switch E2E_BUILD is set (test-only bundle in a distributed build);
//   5. push or in-app payment is switched on without this release's approval (release/requirements.json
//      "approvedFeatures"; absent = nothing approved), even if someone removed it from forbiddenBuildEnv;
//   6. in-app payment is on and EXPO_PUBLIC_PAYMENT_PAGE_HOSTS is missing or has an entry the app's own payment-host
//      rule (lib/paymentPage.ts normaliseHosts, shared with the website) does not accept;
//   0. (review 10 Dec, checked first) the EAS build profile is not one this guard knows (fails closed), or its eas.json
//      entry contradicts what that profile is (distribution, channel, EAS environment, development client, extends).
//      Distributed: staging, preview, pilot, production. Development-only: development (a development client).
// and, once the configuration is resolved (checkResolvedConfig):
//   7. the bundle identifier or Android package is not this app's, the version is not this release's, or the native
//      runtime is not tied to the app version (runtimeVersion policy appVersion), so an update could reach the wrong binary.
// A refused configuration stops the build before anything is compiled. Outside EAS builds (local development, tests,
// the release doctor) nothing is refused, so nothing local changes. Never prints values: names only.
// Plain CommonJS so that app.config.ts and jest share one copy.

const fs = require("node:fs");
const path = require("node:path");

const PROJECT_REF = { staging: "pwznauyioqykdwodwpvx", live: "lgujfbwunokobjxlvpuf" };
// Review 10 Dec (#408): every EAS build profile is either a known distributed profile, with what it must be in eas.json,
// or the one development-only profile; anything else fails closed. `preview` is the live app's test-phone profile
// (workflow app "live"): distributed, so guarded.
const DISTRIBUTED = {
  staging:    { app: "staging", distribution: "internal", channel: "staging",    environment: "development" },
  preview:    { app: "live",    distribution: "internal", channel: "preview",    environment: "preview" },
  pilot:      { app: "live",    distribution: "store",    channel: "pilot",      environment: "production" },
  production: { app: "live",    distribution: "store",    channel: "production", environment: "production" },
};
const DEVELOPMENT_ONLY = { development: { developmentClient: true, distribution: "internal", channel: "development", environment: "development" } };
const PROFILE_APP = Object.fromEntries(Object.entries(DISTRIBUTED).map(([k, v]) => [k, v.app]));
const EAS_JSON = path.join(__dirname, "..", "eas.json");
const readEas = (file = EAS_JSON) => JSON.parse(fs.readFileSync(file, "utf8"));
const IDS = { staging: "app.matchslot.mobile.staging", live: "app.matchslot.mobile" };
const FEATURE_SWITCH = { push: "EXPO_PUBLIC_PUSH", payments: "EXPO_PUBLIC_FEE_PAYMENTS" };
const REQ_FILE = path.join(__dirname, "..", "release", "requirements.json");
const readReq = (file = REQ_FILE) => JSON.parse(fs.readFileSync(file, "utf8"));

class BuildGuardError extends Error {
  constructor(message) { super(`MatchSlot build refused: ${message}`); this.name = "BuildGuardError"; }
}

function forbiddenFromRequirements(file = REQ_FILE) {
  const req = readReq(file);
  const list = req.forbiddenBuildEnv;
  if (!Array.isArray(list) || list.some((k) => typeof k !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(k))) {
    throw new BuildGuardError(`release/requirements.json has no valid "forbiddenBuildEnv" list`);
  }
  return list;
}

/** The features this release approves (requirements.json "approvedFeatures": { push: true, … }); absent = none. */
function approvedFromRequirements(file = REQ_FILE) {
  const a = readReq(file).approvedFeatures;
  if (a === undefined) return {};
  if (!a || typeof a !== "object" || Array.isArray(a) || Object.values(a).some((v) => typeof v !== "boolean")) {
    throw new BuildGuardError(`release/requirements.json "approvedFeatures" must map feature names to true/false`);
  }
  return a;
}

// Payment page hosts: the app's own rule (lib/paymentPage.ts normaliseHosts, the same as the website's src/lib/
// paymentPage.ts), loaded from that file (explicit .ts: the Expo config loader and jest both compile it). Every listed
// entry must be one that rule keeps: an entry it would drop silently (a scheme, a port, a path, an IP address, a
// wildcard, unicode) is refused, and an empty list too. If the rule cannot be loaded, the guard refuses.
function appHostRule() {
  try { return require("../lib/paymentPage.ts").normaliseHosts; } catch { return null; }
}
function paymentHostsProblem(value, normaliseHosts = appHostRule()) {
  if (typeof normaliseHosts !== "function") return "cannot be checked (the app's host rule was not provided)";
  const entries = String(value ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  if (!entries.length) return "is missing";
  for (const e of entries) if (normaliseHosts([e]).length !== 1) return `has an entry the app's own rule does not accept (${e.slice(0, 40)})`;
  return null;
}

/** The profile's entry in eas.json must agree with what that profile is (distribution, channel, environment, client). */
function profileProblem(profile, eas) {
  const want = DISTRIBUTED[profile] ?? DEVELOPMENT_ONLY[profile];
  if (!want) return `is not a known profile (known: ${[...Object.keys(DISTRIBUTED), ...Object.keys(DEVELOPMENT_ONLY)].join(", ")})`;
  const got = eas?.build?.[profile];
  if (!got) return "is not in eas.json";
  if (got.extends) return "uses extends, which this guard does not resolve";
  const dist = got.ios?.distribution ?? got.distribution ?? "store";
  const androidDist = got.android?.distribution ?? got.distribution ?? "store";
  if (dist !== want.distribution || androidDist !== want.distribution) return `has distribution ${dist}/${androidDist}, must be ${want.distribution}`;
  if (got.channel !== want.channel) return `has channel ${got.channel ?? "(none)"}, must be ${want.channel}`;
  if (got.environment !== want.environment) return `has EAS environment ${got.environment ?? "(none)"}, must be ${want.environment}`;
  if (!!got.developmentClient !== !!want.developmentClient) return want.developmentClient ? "must be a development client" : "is a development client, which is never distributed";
  return null;
}

/** Returns null (allowed) or throws BuildGuardError. `forbidden` defaults to this release's list. */
function checkBuildEnv(env, forbidden = forbiddenFromRequirements(), approved = approvedFromRequirements(), opts = {}) {
  if (env.EAS_BUILD !== "true" && env.EAS_BUILD !== "1") return null;   // local development and tests: never refused
  const profile = env.EAS_BUILD_PROFILE ?? "";
  if (!profile) throw new BuildGuardError("an EAS build without EAS_BUILD_PROFILE cannot be checked; refused.");
  const pp = profileProblem(profile, opts.eas ?? readEas());
  if (pp) throw new BuildGuardError(`EAS build profile "${profile}" ${pp}.`);
  const app = PROFILE_APP[profile];
  if (!app) return null;   // the development-only profile (a development client): checked above, not distributed
  const set = forbidden.filter((k) => (env[k] ?? "") !== "");
  if (set.length) throw new BuildGuardError(`profile ${profile} has ${set.join(", ")} set; this release forbids them in distributed builds (release/requirements.json).`);
  if ((env.E2E_BUILD ?? "") !== "") throw new BuildGuardError(`profile ${profile} has E2E_BUILD set: the emulator-test bundle is never a distributed build.`);
  for (const [feature, sw] of Object.entries(FEATURE_SWITCH)) {
    if ((env[sw] ?? "") !== "" && approved[feature] !== true) {
      throw new BuildGuardError(`profile ${profile} has ${sw} set, but this release does not approve ${feature} (release/requirements.json "approvedFeatures").`);
    }
  }
  if ((env.EXPO_PUBLIC_FEE_PAYMENTS ?? "") !== "") {
    const p = paymentHostsProblem(env.EXPO_PUBLIC_PAYMENT_PAGE_HOSTS, "normaliseHosts" in opts ? opts.normaliseHosts : appHostRule());
    if (p) throw new BuildGuardError(`profile ${profile} turns in-app payment on, but EXPO_PUBLIC_PAYMENT_PAGE_HOSTS ${p}.`);
  }
  const variantApp = env.APP_VARIANT === "staging" ? "staging" : "live";
  if (variantApp !== app) throw new BuildGuardError(`profile ${profile} must build the ${app} app, but APP_VARIANT makes the ${variantApp} app.`);
  const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec((env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim());
  if (!m || m[1] !== PROJECT_REF[app]) {
    throw new BuildGuardError(`profile ${profile} (${app} app) needs EXPO_PUBLIC_SUPABASE_URL to be the ${app} project's address; it is ${m ? "another project's" : "missing or not a Supabase project address"}.`);
  }
  return null;
}

/** After the configuration is resolved: identifiers, version and runtime of a distributed build. Null or throws. */
function checkResolvedConfig(cfg, env, release = readReq().version) {
  if (env.EAS_BUILD !== "true" && env.EAS_BUILD !== "1") return null;
  const profile = env.EAS_BUILD_PROFILE ?? "";
  const app = PROFILE_APP[profile];
  if (!app) return null;
  const want = IDS[app];
  if (cfg?.ios?.bundleIdentifier !== want) throw new BuildGuardError(`profile ${profile} must build iOS bundle ${want}, the configuration says ${cfg?.ios?.bundleIdentifier ?? "nothing"}.`);
  if (cfg?.android?.package !== want) throw new BuildGuardError(`profile ${profile} must build Android package ${want}, the configuration says ${cfg?.android?.package ?? "nothing"}.`);
  if (cfg?.version !== release) throw new BuildGuardError(`the app version is ${cfg?.version ?? "missing"}, this release is ${release} (release/requirements.json).`);
  const rv = cfg?.runtimeVersion;
  if (!(rv && typeof rv === "object" && rv.policy === "appVersion")) {
    throw new BuildGuardError(`the native runtime must follow the app version (runtimeVersion policy "appVersion"), so an update for this release reaches only this release's binaries.`);
  }
  return null;
}

module.exports = { checkBuildEnv, checkResolvedConfig, forbiddenFromRequirements, approvedFromRequirements, paymentHostsProblem, profileProblem, BuildGuardError, PROJECT_REF, IDS, DISTRIBUTED, DEVELOPMENT_ONLY };
