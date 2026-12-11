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
const m = { ...reviewed };
const diff = (patch, opts = {}) => verify(m, { now: { ...now, ...patch }, ...opts });

test("the same candidate verifies", () => { assert.deepEqual(verify(m, { now }), []); });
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
  assert.match(verify(m, { now, backendMigration: "0123" }).join(), /needs 0132/);
  assert.deepEqual(verify(m, { now, backendMigration: "0132" }), []);   // release/requirements.json minMigration
});
test("the wrong backend contract is detected", () => {
  assert.match(verify(m, { now, backendContract: "abcdef12" }).join(), /contract/);
  assert.deepEqual(verify(m, { now, backendContract: "2aaac88ada2a1edec86fae7616ea12f15716f9cd" }), []);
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
