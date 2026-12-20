#!/usr/bin/env node
// Main's review of the closed-test OTA path (20 Dec): an update must carry the SAME app identity as the build it lands on.
// `eas update --environment <env>` resolves mobile/app.config.ts with that EAS environment's variables. The closed-test
// app shares the staging app's environment ("development"), which holds APP_VARIANT=staging; app.config.ts ignores it
// only when EAS_BUILD_PROFILE is "closedtest", which EAS sets for builds but never for updates. Without this check a
// closed-test update would be exported as "MatchSlot Staging" (scheme matchslot-staging, package ...staging): the
// installed live-package app would then send Google sign-in back to matchslot-staging://, which it does not handle.
// Proven locally on c4 614a0665 (expo config: APP_VARIANT=staging → scheme matchslot-staging; + EAS_BUILD_PROFILE=
// closedtest → matchslot / app.matchslot.mobile).
//   node update-identity-check.mjs <app> <pulled EAS env file>     (run from mobile/, exactly before Publish)
// Resolves the public config the way the Publish step will (the pulled environment + this run's EAS_BUILD_PROFILE) and
// refuses unless name, scheme, Android package and iOS bundle are the target app's. Values of variables are never printed.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const [app, envFile] = process.argv.slice(2);
const refuse = (m) => { console.log(`::error::${m} Nothing was published.`); process.exit(1); };
const WANT = {
  staging:    { name: "MatchSlot Staging", scheme: "matchslot-staging", id: "app.matchslot.mobile.staging" },
  closedtest: { name: "MatchSlot",         scheme: "matchslot",         id: "app.matchslot.mobile" },
  live:       { name: "MatchSlot",         scheme: "matchslot",         id: "app.matchslot.mobile" },
  pilot:      { name: "MatchSlot",         scheme: "matchslot",         id: "app.matchslot.mobile" },
}[app];
if (!WANT) refuse(`Unknown app "${app}".`);
let text; try { text = readFileSync(envFile, "utf8"); } catch { refuse("The update's EAS environment could not be read."); }
const env = { ...process.env };
for (const line of text.split(/\r?\n/)) {
  const m = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
}
// the Publish step's own value (mobile-update.yml): "closedtest" for the closed test, unset otherwise
if (process.env.EAS_BUILD_PROFILE) env.EAS_BUILD_PROFILE = process.env.EAS_BUILD_PROFILE; else delete env.EAS_BUILD_PROFILE;
delete env.EAS_BUILD;
const r = spawnSync("npx", ["expo", "config", "--type", "public", "--json"], { env, encoding: "utf8", maxBuffer: 1 << 26 });
let cfg; try { cfg = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))); } catch { refuse("The app configuration the update would carry could not be resolved."); }
const scheme = Array.isArray(cfg.scheme) ? cfg.scheme[0] : cfg.scheme;
const got = { name: cfg.name, scheme, android: cfg.android?.package, ios: cfg.ios?.bundleIdentifier };
const bad = [];
if (got.name !== WANT.name) bad.push(`name "${got.name}" (want "${WANT.name}")`);
if (got.scheme !== WANT.scheme) bad.push(`scheme "${got.scheme}" (want "${WANT.scheme}")`);
if (got.android !== WANT.id) bad.push(`Android package "${got.android}" (want "${WANT.id}")`);
if (got.ios !== WANT.id) bad.push(`iOS bundle "${got.ios}" (want "${WANT.id}")`);
if (bad.length) refuse(`The ${app} update would carry another app's identity: ${bad.join("; ")}.`);
console.log(`Update identity: the ${app} update carries ${WANT.name} (scheme ${WANT.scheme}, ${WANT.id}), the installed build's own.`);
