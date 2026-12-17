#!/usr/bin/env node
// WS7 (11 Dec): an OTA update goes through the SAME build guard as a binary. `eas update` evaluates app.config.ts
// without EAS_BUILD, so config/buildGuard.js never ran for updates: an EXPO_PUBLIC_PUSH=1 or EXPO_PUBLIC_FEE_PAYMENTS=1
// in the channel's EAS environment would have been inlined into the update's JavaScript. This runs the guard on the
// environment the update will be built with (eas env:pull output), as the distributed profile of that channel.
//   node scripts/ota-guard.mjs <app: staging|live|pilot> <pulled env file> [<names listed by eas env:list, one per line>]
// Exit 0: allowed. Exit 1: refused (reason printed; values never printed).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { checkBuildEnv, BuildGuardError, forbiddenFromRequirements } = require("../config/buildGuard.js");
const { checkReleaseRuntime, RuntimeError } = require("../config/releaseRuntime.js");
const { checkBackendStage, BackendStageError, repoMigrations } = require("../config/backendStage.js");

const refuse = (m) => { console.log(`::error::${m} Nothing was published.`); process.exit(1); };
// WS13 (13 Dec): `--runner-env`, run inside the publishing step itself. The bundle inlines EXPO_PUBLIC_* from this process
// as well as from the EAS environment checked below, so no switch the build guard forbids (release/requirements.json
// "forbiddenBuildEnv") may be set in the runner's own environment, even empty. Names only; values are never printed.
if (process.argv[2] === "--runner-env") {
  let forbidden;
  try { forbidden = forbiddenFromRequirements(); } catch { refuse("release/requirements.json has no forbiddenBuildEnv list."); }
  // 17 Dec: an APPROVED feature switch (push) is still never taken from the runner: it comes only from the channel's EAS
  // environment, which the build guard below judges. So every feature switch is refused here, approved or not.
  forbidden = [...new Set([...forbidden, "EXPO_PUBLIC_PUSH", "EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS", "EXPO_PUBLIC_PHOTO_UPLOADS"])];
  const set = forbidden.filter((n) => Object.prototype.hasOwnProperty.call(process.env, n));
  if (set.length) refuse(`${set.join(", ")} set in the publishing step's own environment.`);
  console.log(`OTA guard: none of the ${forbidden.length} forbidden switches is set in the publishing step's environment.`);
  process.exit(0);
}
const [app, envFile, namesFile] = process.argv.slice(2);
const PROFILE = { staging: "staging", live: "preview", pilot: "pilot" };
if (!PROFILE[app]) refuse(`Unknown app "${app}".`);
let text;
try { text = readFileSync(envFile, "utf8"); } catch { refuse("The update's EAS environment could not be read."); }
const env = {};
for (const line of text.split(/\r?\n/)) {
  const m = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
}
// a switch stored with secret visibility is pulled as a comment: listed, but without a value here → cannot be judged
if (namesFile) {
  let names = [];
  try { names = readFileSync(namesFile, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean); } catch { refuse("The EAS variable names could not be read."); }
  const watched = new Set([...forbiddenFromRequirements(), "EXPO_PUBLIC_PUSH", "EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS", "EXPO_PUBLIC_PHOTO_UPLOADS"]);
  const hidden = names.filter((n) => watched.has(n) && !(n in env));
  if (hidden.length) refuse(`${hidden.join(", ")} exist in the EAS environment but their values are hidden from this check.`);
}
// 17 Dec (Paul: push and badges now, staging phones): release/requirements.json "approvedFeatureApps" limits an approved
// feature to some apps ({ push: ["staging"] }). Checked here, for updates; config/buildGuard.js is part of the native
// fingerprint, so the same rule joins the build guard only at the next native build.
{
  let req;
  try { req = JSON.parse(readFileSync(new URL("../release/requirements.json", import.meta.url), "utf8")); } catch { refuse("release/requirements.json could not be read."); }
  const scope = req.approvedFeatureApps;
  const SW = { push: "EXPO_PUBLIC_PUSH", payments: "EXPO_PUBLIC_FEE_PAYMENTS", photos: "EXPO_PUBLIC_PHOTO_UPLOADS" };
  if (scope !== undefined) {
    const ok = scope && typeof scope === "object" && !Array.isArray(scope) && Object.entries(scope).every(([k, v]) => k in SW && Array.isArray(v) && v.length > 0 && v.every((x) => x === "staging" || x === "live"));
    if (!ok) refuse('release/requirements.json "approvedFeatureApps" must map known feature names to a non-empty list of "staging" and/or "live".');
    const target = app === "staging" ? "staging" : "live";   // pilot and live (preview) updates both reach the live app
    for (const [feature, apps] of Object.entries(scope)) {
      if ((env[SW[feature]] ?? "") !== "" && !apps.includes(target)) refuse(`${SW[feature]} is set, but this release approves ${feature} only for the ${apps.join(" and ")} app (release/requirements.json "approvedFeatureApps").`);
    }
  }
}
try {
  checkBuildEnv({ ...env, EAS_BUILD: "true", EAS_BUILD_PROFILE: PROFILE[app] });
} catch (e) {
  if (e instanceof BuildGuardError) refuse(`The update would be refused as a build: ${e.message}`);
  throw e;
}
// the runtime this update will carry, and the release it belongs to (pilot review item 3)
let rt;
try {
  const appJson = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
  const req = JSON.parse(readFileSync(new URL("../release/requirements.json", import.meta.url), "utf8"));
  rt = checkReleaseRuntime(appJson, req);
  checkBackendStage(req, { migrations: repoMigrations(new URL("../../", import.meta.url).pathname), repoRoot: new URL("../../", import.meta.url).pathname, requireRepo: true });   // numbered, complete, in order, hardened
} catch (e) {
  if (e instanceof RuntimeError) refuse(`Runtime: ${e.message}`);
  if (e instanceof BackendStageError) refuse(`Database: ${e.message}`);
  refuse("app.json or release/requirements.json could not be read.");
}
console.log(`OTA guard: the ${app} update's environment passes the build guard (profile ${PROFILE[app]}); runtime ${rt.runtime}.`);
