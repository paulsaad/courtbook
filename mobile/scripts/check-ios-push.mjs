#!/usr/bin/env node
// WS4 (7 Dec): what the iOS build of each app will ask Apple for, read from the resolved Expo config (introspect: the
// config plugins applied, as EAS prebuild applies them). Local and read-only; contacts no Apple or Expo service.
//   node scripts/check-ios-push.mjs [--json]
// Checks, for the live app (app.matchslot.mobile) and the staging app (app.matchslot.mobile.staging):
//   - the bundle identifier is MatchSlot's (never the legacy app.courtbook.*);
//   - aps-environment is present (the Push Notifications capability: EAS syncs it to the App ID, and the provisioning
//     profile must include it). Expo always writes "development"; Xcode writes "production" into a release archive
//     (ad hoc internal distribution and App Store alike);
//   - Sign in with Apple is still present (com.apple.developer.applesignin = ["Default"]);
//   - the Expo project is still paulsaad/courtbook e55084d2-3e65-4c58-aa2e-5529dcafc77f.
// It cannot check the Apple side (the App ID's capabilities, the profile's entitlements, the APNs key): those are
// reported as external requirements by scripts/release-doctor.mjs.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPO_PROJECT = "e55084d2-3e65-4c58-aa2e-5529dcafc77f";
const APPS = { live: "app.matchslot.mobile", staging: "app.matchslot.mobile.staging" };

function introspect(variant) {
  const env = { ...process.env };
  delete env.APP_VARIANT;
  for (const k of Object.keys(env)) if (k.startsWith("EAS_BUILD") || k.startsWith("MATCHSLOT_FIREBASE")) delete env[k];
  if (variant === "staging") env.APP_VARIANT = "staging";
  return JSON.parse(execFileSync("npx", ["expo", "config", "--type", "introspect", "--json"], { cwd: mobile, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
}

export function checkIos(cfg, variant) {
  const out = [];
  const add = (id, ok, msg) => out.push({ id: `${variant}:${id}`, status: ok ? "PASS" : "FAIL", message: msg });
  const ios = cfg.ios ?? {};
  const ent = ios.entitlements ?? {};
  add("bundle", ios.bundleIdentifier === APPS[variant], `bundle identifier ${ios.bundleIdentifier} (want ${APPS[variant]})`);
  add("legacy", !/courtbook/i.test(String(ios.bundleIdentifier)), "no legacy CourtBook identifier");
  add("aps", ent["aps-environment"] === "development" || ent["aps-environment"] === "production", `aps-environment = ${ent["aps-environment"] ?? "absent"} (Push Notifications capability)`);
  add("siwa", Array.isArray(ent["com.apple.developer.applesignin"]) && ent["com.apple.developer.applesignin"].includes("Default"), "Sign in with Apple entitlement kept");
  add("project", cfg.extra?.eas?.projectId === EXPO_PROJECT && cfg.owner === "paulsaad", `Expo project ${cfg.owner}/${cfg.slug} ${cfg.extra?.eas?.projectId}`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const checks = [...checkIos(introspect("live"), "live"), ...checkIos(introspect("staging"), "staging")];
  const result = checks.every((c) => c.status === "PASS") ? "PASS" : "FAIL";
  if (process.argv.includes("--json")) console.log(JSON.stringify({ result, checks }));
  else { for (const c of checks) console.log(`${c.status.padEnd(5)} ${c.id.padEnd(16)} ${c.message}`); console.log(result); }
  process.exit(result === "PASS" ? 0 : 1);
}
