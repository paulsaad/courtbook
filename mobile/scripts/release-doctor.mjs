#!/usr/bin/env node
// Native release doctor: ONE read-only command answering "is this candidate ready for this build profile?".
// It reuses the existing checks (it does not re-implement them) and never builds through EAS, publishes, deploys,
// changes external configuration or touches credentials.
//   node scripts/release-doctor.mjs --profile staging            human-readable, from mobile/
//   node scripts/release-doctor.mjs --profile pilot --json        machine-readable (CI)
//   --full   also runs the jest suite and the production export checks (slow, ~5 min)
//   --backend-report <file>   a mobile/e2e/db harness report (out/<stage>.json) for the contract check
// Every line is PASS, FAIL, BLOCKED (a required input is not provided yet) or SKIPPED (not run in this mode; never
// counted as a pass), REPORTED (Paul's account of an external step, not verified by a script) or UNVERIFIED (an
// external requirement nobody has verified). Exit: 0 all PASS/SKIPPED-by-choice, 1 any FAIL, 2 any BLOCKED or
// UNVERIFIED (never ready on a report alone).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { profileTarget, resolvedConfig } from "./release-manifest.mjs";
import { BLOCKER_CATEGORIES, blockerShape, devTools, identity, migrationLevel, notificationCapability, separation } from "./release-checks.mjs";

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const profile = opt("--profile") ?? "staging";
const full = args.includes("--full");
const run = (cmd, a, env = {}) => { const r = spawnSync(cmd, a, { cwd: mobile, encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 64 << 20 }); return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` }; };
const rows = [];
const add = (id, status, message) => rows.push({ id, status, message });

// --- source
const git = (a) => run("git", a).out.trim();
const commit = git(["rev-parse", "HEAD"]), tree = git(["rev-parse", "HEAD^{tree}"]);
add("source", "PASS", `commit ${commit} tree ${tree}`);
const dirty = git(["status", "--porcelain", "--", "."]);
add("clean tree", dirty ? "FAIL" : "PASS", dirty ? `uncommitted changes:\n${dirty}` : "nothing uncommitted under mobile/");

// --- identity of the build this profile makes
let target, cfg;
try { target = profileTarget(profile); cfg = resolvedConfig(target.variant); }
catch (e) { add("profile", "FAIL", String(e.message)); }
if (cfg) {
  const reqv = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8")).version;
  const idp = identity(cfg, target.variant, reqv);
  add("identity", idp.length ? "FAIL" : "PASS",
    idp.join("; ") || `profile ${profile} → ${target.variant} app; android ${cfg.android?.package}; ios ${cfg.ios?.bundleIdentifier}; scheme ${cfg.scheme}; name '${cfg.name}'; updates ${cfg.updates?.url}`);
  const runtime = cfg.runtimeVersion?.policy === "appVersion" ? cfg.version : cfg.runtimeVersion;
  const req = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8"));
  add("version/runtime", cfg.version === req.version && runtime === req.version ? "PASS" : "FAIL", `version ${cfg.version}, runtime ${runtime} (required ${req.version})`);
  add("channel/environment", target.channel && target.environment ? "PASS" : "FAIL", `channel ${target.channel}, EAS environment ${target.environment}`);
  const eas = JSON.parse(fs.readFileSync(path.join(mobile, "eas.json"), "utf8")).build;
  const sep = separation(eas);
  add("staging/production separation", sep.length ? "FAIL" : "PASS", sep.join("; ") || "every profile's app, environment and channel are on one side only");
  const dev = devTools(eas, JSON.parse(fs.readFileSync(path.join(mobile, "package.json"), "utf8")));
  add("development tools excluded", dev.length ? "FAIL" : "PASS", dev.join("; ") || "no dev client, dev menu or test switch in store profiles or dependencies");
  const nc0 = notificationCapability(cfg);
  add("notification capability", nc0.length ? "FAIL" : "PASS", nc0.join("; ") || "expo-notifications plugin, POST_NOTIFICATIONS allowed, no background fetch");
  const store = ["production", "pilot"].includes(profile);
  add("store profile", store ? (target.environment === "production" && target.variant === "live" ? "PASS" : "FAIL") : "PASS", store ? "store build: live app, production environment" : "internal build");
}

// --- configuration and dependencies
const fb = run("node", ["scripts/check-firebase.mjs", "--profile", profile, "--json"]);
// 20 Dec: a profile with push off (closedtest, preview, development) has no Firebase file by design; config/firebase.js
// refuses one in its EAS build. The push-release preflight's P1 "not a push release profile" is then not a fault.
const NO_PUSH = createRequire(import.meta.url)("../config/firebase.js").NO_PUSH_PROFILES;
if (NO_PUSH.includes(profile)) add("android push config (Firebase isolation)", "PASS", `push is off for profile ${profile}: no Firebase file is built in (config/firebase.js refuses one in this profile's EAS build)`);
else try {
  const r = JSON.parse(fb.out.trim().split("\n").pop());
  // WS14 (overnight 7→8 Dec): a Firebase file that lives in EAS (reported set by Paul) is not visible to a local check;
  // the row then says so instead of asking for configuration already done.
  const reqs = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8"));
  const reported = new Set(((reqs.external ?? {}).items ?? []).filter((x) => x.provenance === "reported-by-paul").map((x) => x.id));
  const msgs = r.checks.filter((c) => c.status !== "PASS").map((c) =>
    /is not set\. Add/.test(c.message) && reported.has(`firebase-android-${profile === "staging" ? "staging" : "live"}-file`)
      ? `${c.id} the file variable is set in EAS (reported by Paul, row below); a local check cannot see it. It is validated when an authorized build runs`
      : `${c.id} ${c.message}`);
  add("android push config (Firebase isolation)", r.result, msgs.join("; ") || "PASS");
}
catch { add("android push config", "FAIL", fb.out.slice(-400)); }
const pkg = JSON.parse(fs.readFileSync(path.join(mobile, "package.json"), "utf8"));
const bundled = JSON.parse(fs.readFileSync(path.join(mobile, "node_modules/expo/bundledNativeModules.json"), "utf8"));
const deps = ["expo-notifications", "expo-task-manager"].map((d) => [d, pkg.dependencies?.[d], bundled[d]]);
add("notification modules", deps.every(([, have, want]) => have && have === want) ? "PASS" : "FAIL", deps.map(([d, h, w]) => `${d} ${h} (SDK expects ${w})`).join("; "));
const art = run("node", ["scripts/check-store-artwork.mjs", "--app", target?.variant ?? "live"]);
add("approved artwork", art.code === 0 ? "PASS" : "FAIL", art.out.trim().split("\n").slice(-2).join(" "));
const nc = run("bash", ["scripts/check-native-config.sh"]);
add("native configuration (prebuild)", nc.code === 0 ? "PASS" : "FAIL", nc.out.trim().split("\n").filter((l) => l.startsWith("FAIL") || l.startsWith("RESULT")).join(" | "));
const iosPush = run("node", ["scripts/check-ios-push.mjs", "--json"]);
try { const r = JSON.parse(iosPush.out.trim().split("\n").pop()); add("ios push entitlements", r.result, r.checks.filter((c) => c.status !== "PASS").map((c) => `${c.id} ${c.message}`).join("; ") || "aps-environment and Sign in with Apple in both apps; MatchSlot identifiers; Expo project paulsaad/courtbook"); }
catch { add("ios push entitlements", "FAIL", iosPush.out.slice(-400)); }
const tsc = run("npx", ["tsc", "--noEmit", "-p", "."]);
add("type check", tsc.code === 0 ? "PASS" : "FAIL", tsc.code === 0 ? "tsc clean" : tsc.out.split("\n").slice(0, 5).join(" | "));

// --- slow checks (--full)
if (full) {
  const j = run("npx", ["jest", "--ci", "--forceExit", "--silent"]);
  const line = (j.out.match(/Tests:.*$/m) ?? ["?"])[0];
  add("unit and component tests", j.code === 0 ? "PASS" : "FAIL", line);
  const ex = run("bash", ["scripts/check-release-excludes.sh"]);
  add("release bundle (test tools excluded)", ex.code === 0 ? "PASS" : "FAIL", ex.out.trim().split("\n").pop());
} else {
  add("unit and component tests", "SKIPPED", "run with --full (CI runs them on every PR)");
  add("release bundle (test tools excluded)", "SKIPPED", "run with --full (mobile-checks runs it on every PR)");
}

// --- backend contract (from the local database harness, mobile/e2e/db)
const rep = opt("--backend-report");
if (!rep) add("backend contract", "BLOCKED", "no harness report given (bash mobile/e2e/db/matrix.sh, then --backend-report /tmp/native-db/<stage>.json)");
else {
  const r = JSON.parse(fs.readFileSync(rep, "utf8"));
  const bad = r.results.filter((x) => x.status === "FAIL"), missing = r.results.filter((x) => x.status === "UNAVAILABLE");
  add("backend contract", bad.length ? "FAIL" : missing.length ? "BLOCKED" : "PASS", `stage ${r.stage}: ${bad.length} FAIL, ${missing.length} UNAVAILABLE${bad.length ? ` — ${bad.slice(0, 3).map((x) => `${x.fn}: ${x.cause}`).join("; ")}` : ""}`);
  const pinsFile = path.join(mobile, "e2e/db/pins.json");
  const reqm = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8")).backend.minMigration;
  if (!fs.existsSync(pinsFile)) add("migration level", "BLOCKED", "e2e/db/pins.json not in this tree (the harness branch #303 brings it)");
  else { const lv = migrationLevel(r.pins ?? r.stage, JSON.parse(fs.readFileSync(pinsFile, "utf8")), reqm); add("migration level", lv.length ? "FAIL" : "PASS", lv.join("; ") || `harness stage ${r.pins ?? r.stage} reaches ${reqm}`); }
}

// --- database stage (0.9.0): drafts without migration numbers cannot be matched to any database
{
  const st = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8")).backend.stage;
  if (st && st.numbered !== true) add("database stage", "BLOCKED", `stage ${st.name}: ${st.drafts.length} drafts not yet numbered migrations (Main)`);
  else if (st) {
    // WS13: the same rule as the build and OTA guards (complete, ordered, present, ending with the final hardening)
    const { checkBackendStage, repoMigrations } = createRequire(import.meta.url)("../config/backendStage.js");
    try { const r = checkBackendStage(JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8")), { migrations: repoMigrations(path.join(mobile, "..")), repoRoot: path.join(mobile, "..") }); add("database stage", "PASS", `stage ${st.name}: numbered, complete through ${r.top}`); }
    catch (e) { add("database stage", "FAIL", e.message); }
  }
}

// --- known blockers (release/requirements.json, maintained by PR)
const req = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8"));
const shape = blockerShape(req.blockers);
if (shape.length) add("blocker register", "FAIL", shape.join("; "));
for (const b of req.blockers) add(`blocker ${b.id}`, "BLOCKED", `[${b.category}] ${b.what} (${b.owner}, #${b.pr})`);

// --- external push and signing requirements, by provenance (release/requirements.json "external"). Only a script's
// own reading counts as verified; Paul's report is shown as his report; a missing association blocks.
const PROV = { "verified-local": "PASS", "verified-remote": "PASS", "reported-by-paul": "REPORTED", unverified: "UNVERIFIED", blocked: "BLOCKED" };
for (const x of (req.external?.items ?? []).filter((i) => i.profiles.includes(profile))) add(`external ${x.id}`, PROV[x.provenance] ?? "BLOCKED", `[${x.provenance}] ${x.what}`);
add("external verified-remote", "UNVERIFIED", "no Expo, Apple or Google metadata was read (no credentials in this environment; none requested)");

const result = rows.some((r) => r.status === "FAIL") ? "FAIL" : rows.some((r) => r.status === "BLOCKED" || r.status === "UNVERIFIED") ? "BLOCKED" : "PASS";
if (args.includes("--json")) console.log(JSON.stringify({ profile, commit, tree, result, checks: rows }, null, 2));
else {
  for (const r of rows.filter((x) => !x.id.startsWith("blocker "))) console.log(`${r.status.padEnd(11)}${r.id}: ${r.message}`);
  for (const [cat, label] of Object.entries(BLOCKER_CATEGORIES)) {
    const bs = req.blockers.filter((b) => b.category === cat);
    console.log(`\n${label}: ${bs.length || "none"}`);
    for (const b of bs) console.log(`  BLOCKED ${b.id}: ${b.what} (${b.owner}, #${b.pr})`);
  }
  console.log(`\nRESULT for ${profile}: ${result}`);
}
process.exit(result === "PASS" ? 0 : result === "FAIL" ? 1 : 2);
