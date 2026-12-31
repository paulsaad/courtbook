#!/usr/bin/env node
// Release-preflight fault injection (14 Dec, WS20). LOCAL, synthetic: no build, no network, no secret.
// Runs the REAL guards (config/buildGuard.js, config/backendStage.js, scripts/release-manifest.mjs verify,
// scripts/check-store-artwork.mjs) against one correct staging configuration and then against deliberately wrong
// ones. Every wrong one must be REFUSED with a clear message; the correct one must pass.
//   node scripts/release/preflight-faults.mjs            (in a tree whose database stage is numbered: see the doc)
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { checkBuildEnv, checkResolvedConfig } = require(path.join(mobile, "config/buildGuard.js"));
const { checkBackendStage, repoMigrations } = require(path.join(mobile, "config/backendStage.js"));
const { resolvedConfig } = await import(path.join(mobile, "scripts/release-manifest.mjs"));
const req = JSON.parse(fs.readFileSync(path.join(mobile, "release/requirements.json"), "utf8"));
const eas = JSON.parse(fs.readFileSync(path.join(mobile, "eas.json"), "utf8"));
const forbidden = req.forbiddenBuildEnv ?? [];

let pass = 0, fail = 0;
const result = (id, refused, expectRefused, msg) => {
  const good = refused === expectRefused;
  good ? pass++ : fail++;
  console.log(`${good ? "ok  " : "FAIL"}  ${id}: ${refused ? "REFUSED" : "allowed"}${msg ? ` — ${String(msg).split("\n")[0].slice(0, 150)}` : ""}`);
};
const attempt = (fn) => { try { fn(); return [false, ""]; } catch (e) { return [true, e.message]; } };

const ENV = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "staging", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: "https://pwznauyioqykdwodwpvx.supabase.co" };
const cfg = resolvedConfig("staging");
const env = (over) => ({ ...ENV, ...over });
const both = (e, c = cfg, eJson = eas, r = req) => { checkBuildEnv(e, forbidden, undefined, { eas: eJson }); checkResolvedConfig(c, e, r.version, r); };

// 0: the correct configuration passes (else every refusal below would prove nothing)
let [r, m] = attempt(() => both(env({})));
result("C0 correct staging configuration", r, false, m);
const easWith = (profile, patch) => { const x = structuredClone(eas); Object.assign(x.build[profile], patch); return x; };
const cases = [
  ["F1 wrong backend: the live project's address in a staging build", () => both(env({ EXPO_PUBLIC_SUPABASE_URL: "https://lgujfbwunokobjxlvpuf.supabase.co" }))],
  ["F2 backend address missing", () => both(env({ EXPO_PUBLIC_SUPABASE_URL: "" }))],
  ["F3 wrong app identifier (live package in the staging build)", () => both(env({}), { ...cfg, android: { ...cfg.android, package: "app.matchslot.mobile" } })],
  ["F4 wrong iOS bundle", () => both(env({}), { ...cfg, ios: { ...cfg.ios, bundleIdentifier: "app.matchslot.mobile" } })],
  ["F5 wrong update channel (staging profile on production)", () => both(env({}), cfg, easWith("staging", { channel: "production" }))],
  ["F6 unknown build profile", () => both(env({ EAS_BUILD_PROFILE: "beta" }))],
  ["F7 profile without a name", () => both(env({ EAS_BUILD_PROFILE: "" }))],
  ["F8 staging profile building the live app (APP_VARIANT unset)", () => both(env({ APP_VARIANT: "" }))],
  ["F9 fixed runtime version instead of the app version", () => both(env({}), { ...cfg, runtimeVersion: "0.9.0" })],
  ["F10 app version differs from the release", () => both(env({}), { ...cfg, version: "0.8.0" })],
  ["F11 push switched on", () => both(env({ EXPO_PUBLIC_PUSH: "1" }))],
  ["F12 photo uploads switched on", () => both(env({ EXPO_PUBLIC_PHOTO_UPLOADS: "1" }))],
  ["F13 online payments switched on", () => both(env({ EXPO_PUBLIC_FEE_PAYMENTS: "1" }))],
  ["F14 a switch written into eas.json's profile env", () => both(env({}), cfg, easWith("staging", { env: { ...eas.build.staging.env, EXPO_PUBLIC_PUSH: "1" } }))],
  ["F15 the emulator-test bundle (E2E_BUILD) in a distributed build", () => both(env({ E2E_BUILD: "1" }))],
  ...forbidden.map((k) => [`F16 forbidden build variable ${k}`, () => both(env({ [k]: "1" }))]),
  ["F17 development client distributed (staging profile marked developmentClient)", () => both(env({}), cfg, easWith("staging", { developmentClient: true }))],
  ["F18 database stage still drafts (numbered false)", () => { const x = structuredClone(req); x.backend.stage.numbered = false; checkBackendStage(x, { migrations: repoMigrations(path.join(mobile, "..")) }); }],
  ["F19 database stage without the final hardening last", () => { const x = structuredClone(req); x.backend.stage.drafts = x.backend.stage.drafts.slice(0, -1); checkBackendStage(x, { migrations: repoMigrations(path.join(mobile, "..")) }); }],
  ["F20 database stage with an invented migration", () => { const x = structuredClone(req); x.backend.stage.drafts = [...x.backend.stage.drafts.slice(0, -1), "supabase/migrations/0150_invented.sql", x.backend.stage.drafts.at(-1)]; checkBackendStage(x, { migrations: repoMigrations(path.join(mobile, "..")) }); }],
];
for (const [id, fn] of cases) { [r, m] = attempt(fn); result(id, r, true, m); }

// artwork: a staging icon in the live app and a live icon in the staging app (temporary swap of the files, restored)
const art = (app) => { try { execFileSync("node", ["scripts/check-store-artwork.mjs", "--app", app], { cwd: mobile, stdio: "pipe" }); return [false, ""]; } catch (e) { return [true, String(e.stdout ?? "") + String(e.stderr ?? "")]; } };
const approvals = JSON.parse(fs.readFileSync(path.join(mobile, "assets/artwork-approvals.json"), "utf8"));
const liveIcon = Object.keys(approvals.live.files).find((f) => /icon\.png$/.test(f) && !/notification|adaptive/.test(f));
const stagingIcon = Object.keys(approvals.staging.files).find((f) => /icon\.png$/.test(f) && !/notification|adaptive/.test(f));
[r, m] = art("live"); result("C1 live artwork as approved", r, false, m.split("\n").find((l) => /^FAIL/.test(l)));
[r, m] = art("staging"); result("C2 staging artwork as approved", r, false, m.split("\n").find((l) => /^FAIL/.test(l)));
for (const [id, app, target, source] of [["F21 staging icon inside the live app", "live", liveIcon, stagingIcon], ["F22 live icon inside the staging app", "staging", stagingIcon, liveIcon]]) {
  const t = path.join(mobile, target), keep = path.join(os.tmpdir(), `keep-${path.basename(target)}-${process.pid}`);
  fs.copyFileSync(t, keep);
  try { fs.copyFileSync(path.join(mobile, source), t); [r, m] = art(app); } finally { fs.copyFileSync(keep, t); fs.rmSync(keep); }
  result(id, r && /icon/.test(m.split("\n").filter((l) => /^FAIL/.test(l)).join(" ")), true, m.split("\n").find((l) => /^FAIL/.test(l)));
}

// fingerprint: the real manifest of this tree, then the same manifest with another fingerprint
const { generate, verify } = await import(path.join(mobile, "scripts/release-manifest.mjs"));
const real = generate({ profile: "staging" });
const same = verify(real, { profile: "staging", now: real, repoRoot: path.join(mobile, "..") });
result("C3 this tree's own manifest verifies (fingerprint " + real.nativeFingerprint.slice(0, 8) + ")", same.length > 0, false, same.join("; "));
const diffs = verify({ ...real, nativeFingerprint: "0".repeat(40) }, { profile: "staging", now: real, repoRoot: path.join(mobile, "..") });
result("F23 unexpected native fingerprint", diffs.some((d) => /fingerprint/.test(d)), true, diffs.find((d) => /fingerprint/.test(d)));

console.log(`\nPREFLIGHT FAULTS: ${pass} as expected, ${fail} not`);
process.exit(fail ? 1 : 0);
