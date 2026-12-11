#!/usr/bin/env node
// WS2 (10 Dec): the iOS entitlements an app's build will ask for, from the resolved Expo config (introspect applies
// the config plugins as EAS prebuild does). Printed as JSON for .github/scripts/eas-credentials-check.mjs, which
// checks that the provisioning profile in EAS includes each one before a cloud build starts.
//   node scripts/ios-entitlements.mjs <staging|live>  →  {"aps-environment":true,"com.apple.developer.applesignin":["Default"]}
// Presence is what a profile must grant; array values (Sign in with Apple's ["Default"]) must be allowed by the profile.
// aps-environment's value is not compared: Expo writes "development", Xcode writes the profile's value at archive time.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function requiredFromConfig(cfg) {
  const ent = (cfg && cfg.ios && cfg.ios.entitlements) || {};
  const out = {};
  for (const [k, v] of Object.entries(ent)) out[k] = Array.isArray(v) ? v : true;
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const variant = process.argv[2];
  if (!["staging", "live"].includes(variant)) { console.error("usage: ios-entitlements.mjs <staging|live>"); process.exit(2); }
  const env = { ...process.env };
  delete env.APP_VARIANT;
  for (const k of Object.keys(env)) if (k.startsWith("EAS_BUILD") || k.startsWith("MATCHSLOT_FIREBASE")) delete env[k];
  if (variant === "staging") env.APP_VARIANT = "staging";
  const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const cfg = JSON.parse(execFileSync("npx", ["expo", "config", "--type", "introspect", "--json"], { cwd: mobile, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
  const want = variant === "staging" ? "app.matchslot.mobile.staging" : "app.matchslot.mobile";
  if (cfg.ios?.bundleIdentifier !== want) { console.error(`resolved bundle ${cfg.ios?.bundleIdentifier}, expected ${want}`); process.exit(1); }
  const req = requiredFromConfig(cfg);
  if (!Object.keys(req).length) { console.error("no iOS entitlements resolved: refusing to report 'nothing required'"); process.exit(1); }
  process.stdout.write(JSON.stringify(req) + "\n");
}
