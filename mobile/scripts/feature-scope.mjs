// Feature scope (Aux, 17 Dec; Paul's WS2): an approved feature reaches only the apps release/requirements.json names.
//
//   "approvedFeatures":    { "push": true }            the release approves the feature at all
//   "approvedFeatureApps": { "push": ["staging"] }     ...and names every app it may reach ("staging", "live")
//
// A feature switch set in an EAS environment is allowed only when BOTH say yes for the target app. A feature approved
// without an approvedFeatureApps entry reaches no app: the apps must be named, so approving push for the staging phones
// can never let a pilot or production build or update carry it by default.
//
// Why a script and not only config/buildGuard.js: buildGuard.js is loaded by app.config.ts, so it is part of the native
// fingerprint of the installed builds (Android 4 858f6a5aacd2, iOS 5 36abc53a4268). Changing it would stop every update
// from reaching them. This file is not part of the fingerprint. It runs:
//   - in mobile-build.yml before any native build is paid for (--build), on the build's pulled EAS environment;
//   - in the update workflow through scripts/ota-guard.mjs (after coordination with #514).
// With --build it also refuses a tree whose in-build guard (config/buildGuard.js) does not enforce the same rule, so the
// next native build cannot ship without it (the rule then also holds for an EAS build started outside this workflow).
//
// CLI: node scripts/feature-scope.mjs --app staging|live|pilot|closedtest --env-file <pulled env> [--build]
// Exit 0 allowed; exit 1 refused (names only, never values). Nothing is printed from the environment file.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

export const FEATURE_SWITCHES = { push: ["EXPO_PUBLIC_PUSH"], payments: ["EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS"], photos: ["EXPO_PUBLIC_PHOTO_UPLOADS"] };
const APPS = ["staging", "live", "closedtest"];   // "closedtest": the closed-test target only (18 Dec)

/** The app an EAS target builds: pilot is the live app (same package), only its build type and channel differ. */
export function appOf(target) {
  if (target === "staging") return "staging";
  // closedtest (aux/090-closedtest): the live package on the staging database for Google Play closed testing
  if (target === "live" || target === "pilot" || target === "closedtest") return "live";
  return null;
}

/** null when the requirements' feature approvals are well formed, else the problem. */
export function scopeShapeProblem(req) {
  const a = req?.approvedFeatures;
  if (a !== undefined && (!a || typeof a !== "object" || Array.isArray(a) || Object.entries(a).some(([k, v]) => !(k in FEATURE_SWITCHES) || typeof v !== "boolean"))) {
    return '"approvedFeatures" must map known features (push, payments, photos) to true/false';
  }
  const s = req?.approvedFeatureApps;
  if (s === undefined) return null;
  if (!s || typeof s !== "object" || Array.isArray(s)) return '"approvedFeatureApps" must be an object';
  for (const [k, v] of Object.entries(s)) {
    if (!(k in FEATURE_SWITCHES)) return `"approvedFeatureApps" names an unknown feature (${k.slice(0, 20)})`;
    if (!Array.isArray(v) || v.length === 0 || v.some((x) => !APPS.includes(x)) || new Set(v).size !== v.length) return `"approvedFeatureApps".${k} must be a non-empty list of "staging", "live" and/or "closedtest"`;
    if (a?.[k] !== true) return `"approvedFeatureApps".${k} names apps for a feature that "approvedFeatures" does not approve`;
  }
  return null;
}


/** 18 Dec (Paul: push off in the closed test). The closed-test target shares the staging app's EAS environment, so its
 *  bundle can carry EXPO_PUBLIC_PUSH=1. That switch is inert there ONLY while lib/push/switch.ts turns push off on the
 *  closedtest channel. null when the gate is in place, else the problem. Same check in config/buildGuard.js. */
export function closedTestPushGateProblem(switchSource, variantSource) {
  const ok = /export function pushOn\(channel: string \| null = installedChannel\(\)\)/.test(switchSource ?? "")
    && /if \(channel === CLOSED_TEST_CHANNEL\) return false;\s*\/\/ closed-test push gate/.test(switchSource ?? "")
    && /export const CLOSED_TEST_CHANNEL = "closedtest";/.test(variantSource ?? "");
  return ok ? null : "EXPO_PUBLIC_PUSH is set for the closed test, but lib/push/switch.ts no longer turns push off on the closedtest channel (the closed-test push gate); the switch would reach the closed-test app";
}
const readSrc = (rel) => { try { return readFileSync(new URL(rel, import.meta.url), "utf8"); } catch { return ""; } };

/** null when the environment may go to this target, else the reason (switch names only, never values). */
export function featureScopeProblem(env, target, req, sources = { switch: readSrc("../lib/push/switch.ts"), variant: readSrc("../lib/variant.ts") }) {
  const app = appOf(target);
  if (!app) return `unknown target "${String(target).slice(0, 20)}"`;
  const shape = scopeShapeProblem(req);
  if (shape) return `release/requirements.json: ${shape}`;
  for (const [feature, switches] of Object.entries(FEATURE_SWITCHES)) {
    const set = switches.filter((s) => (env[s] ?? "") !== "");
    if (!set.length) continue;
    if (feature === "push" && target === "closedtest") {   // inert in the closed-test app while the channel gate holds
      const g = closedTestPushGateProblem(sources.switch, sources.variant);
      if (g) return g;
      continue;
    }
    if (req?.approvedFeatures?.[feature] !== true) return `${set.join(", ")} set, but this release does not approve ${feature} ("approvedFeatures")`;
    const apps = req?.approvedFeatureApps?.[feature];
    if (!apps) return `${set.join(", ")} set, but "approvedFeatureApps" does not say which apps ${feature} may reach; name them`;
    if (!apps.includes(app) && !(target === "closedtest" && apps.includes("closedtest"))) return `${set.join(", ")} set for the ${app} app (target ${target}), but this release approves ${feature} only for: ${apps.join(", ")}`;
  }
  return null;
}

/** null when config/buildGuard.js enforces approvedFeatureApps inside the EAS build, else the problem. */
export function buildGuardScopeProblem(guard) {
  if (!guard || typeof guard.approvedAppsFromRequirements !== "function" || typeof guard.checkBuildEnv !== "function") {
    return "config/buildGuard.js does not enforce \"approvedFeatureApps\" inside the build: a native build from this tree (here or started elsewhere) could carry an approved feature to an app it is not approved for. Add the scope to the build guard before any native build (it changes the native fingerprint, so it belongs to the next build, never to an update of the installed ones).";
  }
  return null;
}

function parseEnvFile(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return env;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const refuse = (m) => { console.error(`::error::Feature scope: ${m}. Nothing was built or published.`); process.exit(1); };
  const target = val("--app"); const envFile = val("--env-file");
  if (!target || !envFile) refuse("usage: --app staging|live|pilot --env-file <file> [--build]");
  let env, req;
  try { env = parseEnvFile(readFileSync(envFile, "utf8")); } catch { refuse("the EAS environment file could not be read"); }
  try { req = JSON.parse(readFileSync(new URL("../release/requirements.json", import.meta.url), "utf8")); } catch { refuse("release/requirements.json could not be read"); }
  const p = featureScopeProblem(env, target, req);
  if (p) refuse(p);
  if (args.includes("--build")) {
    let guard = null;
    try { guard = createRequire(import.meta.url)("../config/buildGuard.js"); } catch { guard = null; }
    const g = buildGuardScopeProblem(guard);
    if (g) refuse(g);
  }
  console.log(`Feature scope: the ${appOf(target)} app's environment (target ${target}) carries only features approved for it.`);
}
