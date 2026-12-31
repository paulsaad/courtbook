// The closed-test OTA's app config (20 Dec): deliberate failures. node --test scripts/ota-config-check.nodetest.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { identityProblem, IDENTITY } from "./ota-config-check.mjs";

const dir = new URL("..", import.meta.url).pathname;
const version = JSON.parse(readFileSync(join(dir, "app.json"), "utf8")).expo.version;
const cfg = (o = {}) => ({ name: "MatchSlot", scheme: "matchslot", version, runtimeVersion: { policy: "appVersion" },
  updates: { url: "https://u.expo.dev/x" }, android: { package: "app.matchslot.mobile" }, ios: { bundleIdentifier: "app.matchslot.mobile" }, ...o });

test("the closed test's identity is the live package's", () => {
  assert.deepEqual(IDENTITY.closedtest, IDENTITY.live);
  assert.equal(identityProblem("closedtest", cfg(), version), null);
});
test("refused: the staging identity on a closed-test update (the defect this guards)", () => {
  const p = identityProblem("closedtest", cfg({ name: "MatchSlot Staging", scheme: "matchslot-staging", android: { package: "app.matchslot.mobile.staging" } }), version);
  assert.match(p, /another app's identity/); assert.match(p, /scheme "matchslot-staging"/);
});
test("refused: one field wrong is enough (scheme only; iOS only)", () => {
  assert.match(identityProblem("closedtest", cfg({ scheme: "matchslot-staging" }), version), /scheme/);
  assert.match(identityProblem("live", cfg({ ios: { bundleIdentifier: "app.matchslot.mobile.staging" } }), version), /ios/);
});
test("refused: another version, no updates URL, a fixed runtime that is not the version, unknown app", () => {
  assert.match(identityProblem("closedtest", cfg({ version: "0.8.0" }), version), /version/);
  assert.match(identityProblem("closedtest", cfg({ updates: {} }), version), /updates URL/);
  assert.match(identityProblem("closedtest", cfg({ runtimeVersion: "0.0.1" }), version), /runtime/);
  assert.match(identityProblem("preview", cfg(), version), /unknown app/);
});
test("staging stays the staging identity", () => {
  assert.equal(identityProblem("staging", cfg({ name: "MatchSlot Staging", scheme: "matchslot-staging", android: { package: "app.matchslot.mobile.staging" }, ios: { bundleIdentifier: "app.matchslot.mobile.staging" } }), version), null);
  assert.match(identityProblem("staging", cfg(), version), /another app's identity/);
});

// the real app.config.ts, resolved as `eas update --environment development` resolves it (APP_VARIANT=staging pulled)
const run = (extra) => {
  const d = mkdtempSync(join(tmpdir(), "otacfg-")); const f = join(d, "app.env");
  writeFileSync(f, "APP_VARIANT=staging\n");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ...extra };
  return spawnSync(process.execPath, [join(dir, "scripts/ota-config-check.mjs"), "closedtest", f], { cwd: dir, env, encoding: "utf8" });
};
test("real config: without EAS_BUILD_PROFILE the closed-test update would be the staging app → refused", () => {
  const r = run({});
  assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, /matchslot-staging/);
});
test("real config: with EAS_BUILD_PROFILE=closedtest (as the workflow sets it) → the build's identity", () => {
  const r = run({ EAS_BUILD_PROFILE: "closedtest" });
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /app\.matchslot\.mobile, matchslot:\/\//);
});
