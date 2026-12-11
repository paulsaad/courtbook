// node --test scripts/release-manifest.nodetest.mjs   (from mobile/)
// The manifest detects a candidate that changed after review, and the runtime/channel protections hold on the
// RESOLVED configuration of every build profile (not on comments).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { generate, profileTarget, resolvedConfig, verify } from "./release-manifest.mjs";

const reviewed = generate({ profile: "staging", fingerprint: false });
const now = { ...reviewed, clean: true };
// the other properties are tested on a manifest whose drafts are numbered; the real (un-numbered) one must refuse
// WS13: a numbered stage must be real (files present, complete, ending with the final hardening). The stand-in is the
// repository's own 0135 above the 0134 base: the database must then reach 0135.
const mig135 = fs.readdirSync("../supabase/migrations").find((f) => f.startsWith("0135_"));
const m = { ...reviewed, backend: { ...reviewed.backend, minMigration: "0134", stage: { name: "s8", numbered: true, finalHardening: mig135.slice(5, -4), drafts: [`supabase/migrations/${mig135}`] } } };
now.backend = m.backend;
const diff = (patch, opts = {}) => verify(m, { now: { ...now, ...patch }, ...opts });

test("the same candidate verifies (stage numbered)", () => { assert.deepEqual(verify(m, { now }), []); });
test("the real 0.9.0 manifest refuses while its drafts have no numbers", () => {
  assert.match(verify(reviewed, { now: { ...now, backend: reviewed.backend } }).join(), /drafts without a migration number/);
});
test("a different commit is detected", () => { assert.match(diff({ commit: "0".repeat(40) }).join(), /commit/); });
test("modified source (another tree) is detected", () => { assert.match(diff({ tree: "f".repeat(40) }).join(), /source tree/); });
test("uncommitted changes are detected", () => { assert.match(diff({ clean: false }).join(), /uncommitted/); });
test("a changed asset is detected", () => {
  const [f] = Object.keys(now.assets);
  assert.match(diff({ assets: { ...now.assets, [f]: "deadbeef".repeat(8) } }).join(), new RegExp(`asset ${f.replace(/[./]/g, "\\$&")}`));
});
test("a changed runtime is detected", () => { assert.match(diff({ runtime: "0.8.1" }).join(), /runtime/); });
test("the wrong environment or channel is detected", () => {
  assert.match(diff({ target: profileTarget("production") }).join(), /target/);
  assert.match(diff({ target: { ...now.target, environment: "production" } }).join(), /target/);
});
test("a backend below the required migration is detected", () => {
  assert.match(verify(m, { now, backendMigration: "0132" }).join(), /needs 0135/);
  assert.deepEqual(verify(m, { now, backendMigration: "0135" }), []);   // the stage's last migration
});
test("the wrong backend contract is detected", () => {
  assert.match(verify(m, { now, backendContract: "abcdef12" }).join(), /contract/);
  assert.match(verify(m, { now, backendContract: "2aaac88ada2a1edec86fae7616ea12f15716f9cd" }).join(), /contract/);   // 0.8.0's #374
  assert.deepEqual(verify(m, { now, backendContract: JSON.parse(fs.readFileSync("release/requirements.json", "utf8")).backend.contract.sha }), []);
});

// ------------------------------------------------------------------ §48 old-runtime and environment protection
const eas = JSON.parse(fs.readFileSync("eas.json", "utf8")).build;
const live = resolvedConfig("live"), staging = resolvedConfig("staging");
const REL = JSON.parse(fs.readFileSync("release/requirements.json", "utf8"));
test("this release runs on its own runtime: binaries of the versions it supersedes (0.7.0, 0.8.0) can never receive its updates", () => {
  assert.ok(REL.supersedes.includes("0.8.0") && !REL.supersedes.includes(REL.version));
  for (const c of [live, staging]) {
    assert.equal(c.version, REL.version);
    assert.deepEqual(c.runtimeVersion, { policy: "appVersion" });   // runtime = version, so 0.8.0 ≠ 0.7.0
  }
});
test("staging and live builds take updates from different channels (same Expo project, isolated by channel)", () => {
  const ch = (p) => eas[p].channel;
  const stagingProfiles = Object.keys(eas).filter((p) => eas[p].env?.APP_VARIANT === "staging");
  const liveStore = ["production", "pilot"];
  assert.deepEqual(stagingProfiles, ["staging"]);
  for (const p of liveStore) assert.notEqual(ch(p), ch("staging"));
  assert.equal(new Set(Object.keys(eas).map(ch)).size, Object.keys(eas).length, "every profile has its own channel");
  assert.equal(live.updates.url, staging.updates.url);                // one project: channel + runtime decide
});
test("test-only builds cannot be mistaken for store releases", () => {
  for (const p of ["development", "preview"]) { assert.equal(eas[p].distribution, "internal"); assert.notEqual(eas[p].environment, "production"); }
  for (const p of ["production", "pilot"]) assert.equal(eas[p].environment, "production");
  assert.notEqual(staging.android.package, live.android.package);
  assert.notEqual(staging.ios.bundleIdentifier, live.ios.bundleIdentifier);
  assert.notEqual(staging.scheme, live.scheme);
});
test("emulator test builds (E2E_BUILD=1) have updates switched off (resolved config)", () => {
  const cfg = JSON.parse(execFileSync("npx", ["expo", "config", "--json", "--type", "public"], { encoding: "utf8", env: { ...process.env, E2E_BUILD: "1" } }));
  assert.equal(cfg.updates.enabled, false);
  assert.notEqual(live.updates.enabled, false);
});

// ------------------------------------------------------------------ 0.9.0 review item 1: drafts without numbers
test("drafts without migration numbers: verify refuses (fail closed); numbered: no stage difference", () => {
  const base = (stage) => ({ commit: "c", tree: "t", clean: true, target: {}, version: "0.9.0", runtime: "0.9.0", identifiers: {},
    nativeFingerprint: null, assets: {}, backend: { minMigration: "0135", stage, contract: { sha: "x" }, functions: [] } });
  const m = base({ name: "s8", drafts: ["a", "b"], numbered: false });
  assert.match(verify(m, { now: { ...m } }).join(), /drafts without a migration number/);
  const n = base({ name: "s8", drafts: ["a"], numbered: true });
  assert.match(verify(n, { now: { ...n } }).join(), /not a numbered migration file/);   // WS13: "numbered" with draft-like names
  // WS13: a numbered stage's files must exist in the repository; the database must reach the stage's LAST migration.
  const mig = fs.readdirSync("../supabase/migrations").filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  const top = mig.filter((f) => Number(f.slice(0, 4)) <= 135).pop(), prev = mig.filter((f) => Number(f.slice(0, 4)) <= 134).pop();
  const real = (files, fin) => ({ ...base({ name: "sX", numbered: true, finalHardening: fin, drafts: files.map((f) => `supabase/migrations/${f}`) }), backend: { ...base(null).backend, minMigration: prev.slice(0, 4), stage: { name: "sX", numbered: true, finalHardening: fin, drafts: [`supabase/migrations/${top}`] } } });
  const ok = real([top], top.slice(5, -4));
  assert.deepEqual(verify(ok, { now: { ...ok } }), []);
  assert.match(verify(ok, { now: { ...ok }, backendMigration: prev.slice(0, 4) }).join(), new RegExp(`needs ${top.slice(0, 4)}`));
  const inv = { ...ok, backend: { ...ok.backend, stage: { ...ok.backend.stage, drafts: [`supabase/migrations/${top.slice(0, 5)}invented_name.sql`], finalHardening: "invented_name" } } };
  assert.match(verify(inv, { now: { ...inv } }).join(), /does not exist in supabase\/migrations/);
  const r = JSON.parse(fs.readFileSync("release/requirements.json", "utf8"));
  assert.equal(r.backend.stage.numbered, false);   // today: drafts; this test is changed by the PR that numbers them
});
