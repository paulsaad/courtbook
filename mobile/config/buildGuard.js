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
const { checkBackendStage, BackendStageError, repoMigrations } = require("./backendStage");
const { checkStorageRuntime, storageFormatOfTree, RuntimeError } = require("./releaseRuntime");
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
  // Paul (16 Dec): Google Play closed testing. The live app's identity (app.matchslot.mobile, so the closed track
  // becomes the production listing) with the STAGING database, Android only, on its own update channel. The app
  // accepts this pairing only from a binary on this channel (lib/variant.ts), never from a pilot or production one.
  // 18 Dec (Paul: prepare Android closed testing AND iOS TestFlight): both platforms; the same identity, database and
  // channel. iOS: an App Store build of app.matchslot.mobile for TestFlight only, never submitted for App Store review.
  closedtest: { app: "live", backend: "staging", distribution: "store", channel: "closedtest", environment: "development" },
};
const DEVELOPMENT_ONLY = { development: { developmentClient: true, distribution: "internal", channel: "development", environment: "development" } };
const PROFILE_APP = Object.fromEntries(Object.entries(DISTRIBUTED).map(([k, v]) => [k, v.app]));
const EAS_JSON = path.join(__dirname, "..", "eas.json");
const readEas = (file = EAS_JSON) => JSON.parse(fs.readFileSync(file, "utf8"));
const IDS = { staging: "app.matchslot.mobile.staging", live: "app.matchslot.mobile" };
const FEATURE_SWITCH = { push: "EXPO_PUBLIC_PUSH", payments: "EXPO_PUBLIC_FEE_PAYMENTS", photos: "EXPO_PUBLIC_PHOTO_UPLOADS" };   // photos: Paul 13 Dec, off until activation
const REQ_FILE = path.join(__dirname, "..", "release", "requirements.json");
// a requirements file that cannot be read or parsed refuses the build with its own message (never a silent default)
const readReq = (file = REQ_FILE) => {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { throw new BuildGuardError(`release/requirements.json cannot be read`); }
  let o;
  try { o = JSON.parse(text); } catch { throw new BuildGuardError(`release/requirements.json is not valid JSON`); }
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new BuildGuardError(`release/requirements.json is not an object`);
  return o;
};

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
  // 11 Dec: a misspelled feature ("pushh": true) must not pass as "nothing approved" while the author thinks it is
  const unknown = Object.keys(a).filter((k) => !(k in FEATURE_SWITCH));
  if (unknown.length) throw new BuildGuardError(`release/requirements.json "approvedFeatures" names unknown feature(s): ${unknown.join(", ")} (known: ${Object.keys(FEATURE_SWITCH).join(", ")})`);
  // an approved feature whose switch the same file forbids is a contradiction, refused as such
  const forbidden = Array.isArray(readReq(file).forbiddenBuildEnv) ? readReq(file).forbiddenBuildEnv : [];
  const both = Object.keys(a).filter((k) => a[k] === true && forbidden.includes(FEATURE_SWITCH[k]));
  if (both.length) throw new BuildGuardError(`release/requirements.json approves ${both.join(", ")} but also forbids ${both.map((k) => FEATURE_SWITCH[k]).join(", ")}`);
  return a;
}

/** Which apps each approved feature may reach (requirements.json "approvedFeatureApps": { push: ["staging"] }).
 *  WS2 (Paul, 17 Dec): an approved feature with no entry reaches NO app; the apps must be named. Same rule as
 *  scripts/feature-scope.mjs, which the build workflow runs before a build; here it also holds for a build started
 *  elsewhere. This file is part of the native fingerprint: this change belongs to the next native build only. */
function approvedAppsFromRequirements(file = REQ_FILE) {
  const a = readReq(file).approvedFeatureApps;
  if (a === undefined) return {};
  const ok = a && typeof a === "object" && !Array.isArray(a) && Object.entries(a).every(([k, v]) =>
    k in FEATURE_SWITCH && Array.isArray(v) && v.length > 0 && new Set(v).size === v.length && v.every((x) => x === "staging" || x === "live" || x === "closedtest"));
  if (!ok) throw new BuildGuardError(`release/requirements.json "approvedFeatureApps" must map known features to a non-empty list of "staging", "live" and/or "closedtest"`);
  return a;
}

/** 18 Dec: the closed-test push gate (same rule as scripts/feature-scope.mjs closedTestPushGateProblem). The closed-test
 *  profile shares the staging app's EAS environment (EAS environment variables win over eas.json), so EXPO_PUBLIC_PUSH=1
 *  may reach its bundle; it is inert there only while lib/push/switch.ts turns push off on the closedtest channel. */
function closedTestPushGateOk(read = (rel) => { try { return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); } catch { return ""; } }) {
  const sw = read("lib/push/switch.ts"), v = read("lib/variant.ts");
  return /export function pushOn\(channel: string \| null = installedChannel\(\)\)/.test(sw)
    && /if \(channel === CLOSED_TEST_CHANNEL\) return false;\s*\/\/ closed-test push gate/.test(sw)
    && /export const CLOSED_TEST_CHANNEL = "closedtest";/.test(v);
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
    const v = env[sw] ?? "";
    if (v !== "" && feature === "push" && profile === "closedtest") {   // inert in the closed-test app (gate above)
      if (!(opts.closedTestPushGateOk ?? closedTestPushGateOk)()) throw new BuildGuardError(`profile closedtest has ${sw} set, but lib/push/switch.ts no longer turns push off on the closedtest channel (the closed-test push gate); the switch would reach the closed-test app.`);
      continue;
    }
    if (v !== "" && approved[feature] !== true) {
      throw new BuildGuardError(`profile ${profile} has ${sw} set, but this release does not approve ${feature} (release/requirements.json "approvedFeatures").`);
    }
    const apps = (opts.approvedApps ?? approvedAppsFromRequirements())[feature];
    if (v !== "" && !apps) throw new BuildGuardError(`profile ${profile} has ${sw} set, but release/requirements.json "approvedFeatureApps" does not say which apps ${feature} may reach.`);
    // "closedtest" (18 Dec): approves the closed-test profile ONLY (the live package on the staging database), never
    // pilot, production or preview, which "live" would also reach
    if (v !== "" && !apps.includes(app) && !(profile === "closedtest" && apps.includes("closedtest"))) throw new BuildGuardError(`profile ${profile} has ${sw} set for the ${app} app, but this release approves ${feature} only for: ${apps.join(", ")} ("approvedFeatureApps").`);
    // the app turns a feature on only for exactly "1" (lib/push/switch.ts, lib/payments.ts): any other spelling
    // ("true", "yes", " 1") would build a binary whose guard and runtime disagree; refused
    if (v !== "" && v !== "1") throw new BuildGuardError(`profile ${profile} has ${sw}=${JSON.stringify(v.slice(0, 10))}; the app reads only "1" as on. Use "1" or leave it unset.`);
  }
  // a feature switch written into eas.json's profile env is a build-profile source the EAS dashboard does not show
  const profEnv = (opts.eas ?? readEas()).build?.[profile]?.env ?? {};
  const inProfile = [...forbidden, ...Object.values(FEATURE_SWITCH)].filter((k) => k in profEnv);
  if (inProfile.length) throw new BuildGuardError(`eas.json profile ${profile} sets ${[...new Set(inProfile)].join(", ")} in its env; feature switches are never set in eas.json.`);
  if ((env.EXPO_PUBLIC_FEE_PAYMENTS ?? "") !== "") {
    const p = paymentHostsProblem(env.EXPO_PUBLIC_PAYMENT_PAGE_HOSTS, "normaliseHosts" in opts ? opts.normaliseHosts : appHostRule());
    if (p) throw new BuildGuardError(`profile ${profile} turns in-app payment on, but EXPO_PUBLIC_PAYMENT_PAGE_HOSTS ${p}.`);
  }
  // closedtest builds with the staging app's EAS environment (APP_VARIANT=staging there); app.config.ts ignores it for
  // this profile, so the live app is built; checkResolvedConfig still requires the live package
  const variantApp = env.APP_VARIANT === "staging" && profile !== "closedtest" ? "staging" : "live";
  if (variantApp !== app) throw new BuildGuardError(`profile ${profile} must build the ${app} app, but APP_VARIANT makes the ${variantApp} app.`);
  const only = DISTRIBUTED[profile].platform;
  if (only && (env.EAS_BUILD_PLATFORM ?? "") !== only) throw new BuildGuardError(`profile ${profile} builds ${only} only; this build is ${env.EAS_BUILD_PLATFORM || "for an unknown platform"}.`);
  const backend = DISTRIBUTED[profile].backend ?? app;
  const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec((env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim());
  if (!m || m[1] !== PROJECT_REF[backend]) {
    throw new BuildGuardError(`profile ${profile} (${app} app) needs EXPO_PUBLIC_SUPABASE_URL to be the ${backend} project's address; it is ${m ? "another project's" : "missing or not a Supabase project address"}.`);
  }
  return null;
}

/**
 * After the configuration is resolved: identifiers, version, runtime and numbered database changes of a distributed
 * build. Null or throws.
 * @param {any} cfg @param {Record<string, string | undefined>} env @param {string} [release]
 * @param {any} [req] release/requirements.json (read from the tree when omitted)
 */
function checkResolvedConfig(cfg, env, release = readReq().version, req = undefined) {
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
  // 28 Dec (aux-129): a new storage format only at a fresh runtime (config/releaseRuntime.js), for builds as for updates
  try { checkStorageRuntime(cfg.version, req === undefined ? readReq() : req, storageFormatOfTree()); }
  catch (e) { if (e instanceof RuntimeError) throw new BuildGuardError(`profile ${profile}: ${e.message}`); throw e; }
  // final review item 2: the database changes this release needs must be numbered migrations (config/backendStage.js)
  // the repository's migrations, when the build has them (EAS uploads the repository; locally they are always there)
  try { checkBackendStage(req === undefined ? readReq() : req, req === undefined ? { migrations: repoMigrations(path.join(__dirname, "..", "..")), repoRoot: path.join(__dirname, "..", ".."), requireRepo: true } : {}); }
  catch (e) { if (e instanceof BackendStageError) throw new BuildGuardError(`profile ${profile}: ${e.message}`); throw e; }
  return null;
}

module.exports = { checkBuildEnv, checkResolvedConfig, closedTestPushGateOk, forbiddenFromRequirements, approvedFromRequirements, approvedAppsFromRequirements, paymentHostsProblem, profileProblem, BuildGuardError, PROJECT_REF, IDS, DISTRIBUTED, DEVELOPMENT_ONLY };
