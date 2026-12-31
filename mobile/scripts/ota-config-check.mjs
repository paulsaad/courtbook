#!/usr/bin/env node
// 20 Dec (closed-test OTA assessment): an update carries the app config it was exported with (scheme, name, package,
// runtime), and the app reads that config while the update runs (Constants.expoConfig: the Google sign-in return address
// is `${scheme}://auth-callback`). `eas update --environment <env>` resolves app.config.ts with that EAS environment's
// variables, which for the closed test are the STAGING app's (APP_VARIANT=staging), and WITHOUT EAS_BUILD_PROFILE: the
// closed-test update would then have been exported as "MatchSlot Staging" (matchslot-staging://, …mobile.staging) for a
// live-package build. This resolves the config exactly as the update will (this step's environment + the pulled EAS
// environment) and refuses unless it is the identity of the installed build for that app.
//   node scripts/ota-config-check.mjs <app: staging|live|pilot|closedtest> <pulled env file>
//   node scripts/ota-config-check.mjs --resolved <app> <config.json>     (tests: judge an already resolved config)
// Exit 0: same identity as the build. Exit 1: refused (reason printed; no values of variables are printed).
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const IDENTITY = {
  staging: { name: "MatchSlot Staging", scheme: "matchslot-staging", android: "app.matchslot.mobile.staging", ios: "app.matchslot.mobile.staging" },
  live: { name: "MatchSlot", scheme: "matchslot", android: "app.matchslot.mobile", ios: "app.matchslot.mobile" },
  pilot: { name: "MatchSlot", scheme: "matchslot", android: "app.matchslot.mobile", ios: "app.matchslot.mobile" },
  closedtest: { name: "MatchSlot", scheme: "matchslot", android: "app.matchslot.mobile", ios: "app.matchslot.mobile" },
};

/** null when the resolved config is the build's identity, else the reason. */
export function identityProblem(app, cfg, appVersion) {
  const want = IDENTITY[app];
  if (!want) return `unknown app "${app}"`;
  if (!cfg || typeof cfg !== "object") return "the app config could not be resolved";
  const scheme = Array.isArray(cfg.scheme) ? cfg.scheme[0] : cfg.scheme;
  const got = { name: cfg.name, scheme, android: cfg.android?.package, ios: cfg.ios?.bundleIdentifier };
  const wrong = Object.keys(want).filter((k) => got[k] !== want[k]).map((k) => `${k} "${got[k] ?? "none"}" (build: "${want[k]}")`);
  if (wrong.length) return `the update would carry another app's identity: ${wrong.join(", ")}`;
  const rv = cfg.runtimeVersion;
  if (!(rv && typeof rv === "object" && rv.policy === "appVersion") && rv !== appVersion) return "the runtime version is not the app version";
  if (appVersion && cfg.version !== appVersion) return `version "${cfg.version}" is not app.json's "${appVersion}"`;
  if (!cfg.updates?.url) return "the config has no updates URL";
  return null;
}

function parseEnv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return env;
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const refuse = (m) => { console.log(`::error::${m} Nothing was published.`); process.exit(1); };
  const appJson = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
  const version = appJson.expo?.version;
  let app, cfg;
  if (process.argv[2] === "--resolved") {
    app = process.argv[3];
    try { cfg = JSON.parse(readFileSync(process.argv[4], "utf8")); } catch { refuse("The resolved config could not be read."); }
  } else {
    app = process.argv[2];
    let pulled;
    try { pulled = parseEnv(readFileSync(process.argv[3], "utf8")); } catch { refuse("The update's EAS environment could not be read."); }
    // as `eas update --environment`: the EAS environment's variables over this step's own
    const r = spawnSync("npx", ["expo", "config", "--type", "public", "--json"], {
      cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, ...pulled }, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
    });
    if (r.status !== 0) refuse("The app config could not be resolved with the update's environment.");
    try { cfg = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))); } catch { refuse("The resolved app config was not JSON."); }
  }
  const p = identityProblem(app, cfg, version);
  if (p) refuse(`Update config (${app}): ${p}.`);
  console.log(`Update config: the ${app} update carries the build's identity (${IDENTITY[app].android}, ${IDENTITY[app].scheme}://, runtime ${version}).`);
}
