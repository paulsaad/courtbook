#!/usr/bin/env node
// Release preflight for Android push configuration. Read-only; never prints file contents.
//   node scripts/check-firebase.mjs --profile staging            (from mobile/; reads the profile's variable)
//   node scripts/check-firebase.mjs --profile pilot --json
// Checks, for the EAS profile about to be built:
//   P1 the profile is an authorized push release profile, and eas.json maps it to the right app and EAS environment;
//   P2 the approved Firebase project ID for that app is recorded (config/firebase-projects.json);
//   P3 the app's own file variable is set (and the other app's variable is not used in its place);
//   P4 the file is a google-services.json (not the privileged service-account key), valid JSON, one client, this package;
//   P5 its project is the approved one.
// Exit 0 = PASS, 1 = FAIL (wrong configuration), 2 = BLOCKED (configuration not provided yet).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const mobile = path.resolve(here, "..");
const fb = require(path.join(mobile, "config", "firebase.js"));

export function preflight({ profile, env = process.env, easJson = path.join(mobile, "eas.json"), projectsFile = fb.PROJECTS_FILE, repoRoot = path.resolve(mobile, "..") }) {
  const checks = [];
  const add = (id, status, message) => checks.push({ id, status, message });
  const eas = JSON.parse(fs.readFileSync(easJson, "utf8"));
  const prof = eas.build && eas.build[profile];
  const variant = Object.keys(fb.VARIANTS).find((v) => fb.VARIANTS[v].profiles.includes(profile));
  if (!prof) add("P1", "FAIL", `EAS profile "${profile}" does not exist in eas.json.`);
  else if (fb.NO_PUSH_PROFILES.includes(profile) || !variant) add("P1", "FAIL", `EAS profile "${profile}" is not an authorized push release profile (allowed: ${Object.values(fb.VARIANTS).flatMap((v) => v.profiles).join(", ")}).`);
  else {
    const want = fb.VARIANTS[variant];
    const profVariant = (prof.env && prof.env.APP_VARIANT) === "staging" ? "staging" : "live";
    if (profVariant !== variant) add("P1", "FAIL", `eas.json profile "${profile}" builds the ${profVariant} app; expected ${variant}.`);
    else if (prof.environment !== want.easEnvironment) add("P1", "FAIL", `eas.json profile "${profile}" uses EAS environment "${prof.environment}"; the ${variant} app's file variable lives in "${want.easEnvironment}".`);
    else add("P1", "PASS", `profile "${profile}" → ${variant} app ${want.pkg}, EAS environment "${want.easEnvironment}".`);
  }
  if (checks.some((c) => c.status === "FAIL")) return summarize(checks);
  const want = fb.VARIANTS[variant];
  let expected = null;
  try { expected = fb.expectedProjects(projectsFile)[variant]; } catch { add("P2", "FAIL", "config/firebase-projects.json is unreadable."); return summarize(checks); }
  add("P2", expected ? "PASS" : "BLOCKED", expected ? `approved ${variant} project: ${expected}.` : `no approved ${variant} Firebase project ID in config/firebase-projects.json (Paul creates the project; its ID is then recorded by PR).`);
  const other = fb.VARIANTS[variant === "staging" ? "live" : "staging"].envVar;
  const file = env[want.envVar];
  if (!file) {
    add("P3", env[other] ? "FAIL" : "BLOCKED", env[other]
      ? `${want.envVar} is not set but ${other} (the other app's file) is; each app uses only its own.`
      : `${want.envVar} is not set. Add google-services.json for ${want.pkg} as an EAS file variable in the "${want.easEnvironment}" environment.`);
    return summarize(checks);
  }
  if (path.resolve(file).startsWith(repoRoot + path.sep)) { add("P3", "FAIL", `${want.envVar} points inside the repository; use the EAS file variable.`); return summarize(checks); }
  add("P3", "PASS", `${want.envVar} is set.`);
  try {
    const got = fb.validateClientFile(file, variant, null);
    add("P4", "PASS", `google-services.json with one client, ${got.pkg}.`);
    if (!expected) add("P5", "BLOCKED", "project identity not checked: no approved project ID yet.");
    else if (got.projectId !== expected) add("P5", "FAIL", `Firebase project "${got.projectId}" is not the approved ${variant} project "${expected}".`);
    else add("P5", "PASS", `project ${got.projectId}.`);
  } catch (e) {
    if (e instanceof fb.FirebaseConfigError) add("P4", "FAIL", e.message);
    else throw e;
  }
  return summarize(checks);
}

function summarize(checks) {
  const result = checks.some((c) => c.status === "FAIL") ? "FAIL" : checks.some((c) => c.status === "BLOCKED") ? "BLOCKED" : "PASS";
  return { result, checks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--profile");
  const profile = i >= 0 ? args[i + 1] : null;
  if (!profile) { console.error("usage: node scripts/check-firebase.mjs --profile <staging|production|pilot> [--json]"); process.exit(1); }
  const out = preflight({ profile });
  if (args.includes("--json")) console.log(JSON.stringify(out));
  else { for (const c of out.checks) console.log(`${c.status.padEnd(8)}${c.id}  ${c.message}`); console.log(`\nRESULT: ${out.result}`); }
  process.exit(out.result === "PASS" ? 0 : out.result === "FAIL" ? 1 : 2);
}
