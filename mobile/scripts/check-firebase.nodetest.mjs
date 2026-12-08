// node --test scripts/check-firebase.nodetest.mjs   (from mobile/)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { preflight } from "./check-firebase.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fbpre-"));
const projects = path.join(dir, "projects.json");
fs.writeFileSync(projects, JSON.stringify({ staging: "matchslot-stg-test1", live: "matchslot-live-test1" }));
const unset = path.join(dir, "unset.json");
fs.writeFileSync(unset, JSON.stringify({ staging: null, live: null }));
const gs = (id, ...pkgs) => { const p = path.join(dir, `${id}-${pkgs.join("_")}.json`); fs.writeFileSync(p, JSON.stringify({ project_info: { project_id: id }, client: pkgs.map((pkg) => ({ client_info: { android_client_info: { package_name: pkg } } })) })); return p; };
const STG = "app.matchslot.mobile.staging", LIVE = "app.matchslot.mobile";
const status = (r, id) => r.checks.find((c) => c.id === id)?.status;

test("staging: everything right → PASS", () => {
  const r = preflight({ profile: "staging", projectsFile: projects, env: { MATCHSLOT_FIREBASE_ANDROID_STAGING: gs("matchslot-stg-test1", STG) } });
  assert.equal(r.result, "PASS", JSON.stringify(r));
});
test("pilot: everything right → PASS", () => {
  const r = preflight({ profile: "pilot", projectsFile: projects, env: { MATCHSLOT_FIREBASE_ANDROID_LIVE: gs("matchslot-live-test1", LIVE) } });
  assert.equal(r.result, "PASS");
});
test("not provided yet → BLOCKED, never PASS", () => {
  const r = preflight({ profile: "staging", projectsFile: unset, env: {} });
  assert.equal(r.result, "BLOCKED");
  assert.equal(status(r, "P2"), "BLOCKED");
  assert.equal(status(r, "P3"), "BLOCKED");
  assert.match(r.checks.find((c) => c.id === "P3").message, /EAS file variable in the "development" environment/);
});
test("the repository as committed: BLOCKED for every release profile", () => {
  for (const profile of ["staging", "production", "pilot"]) assert.equal(preflight({ profile, env: {} }).result, "BLOCKED");
});
test("cross-environment and wrong files → FAIL", () => {
  assert.equal(preflight({ profile: "staging", projectsFile: projects, env: { MATCHSLOT_FIREBASE_ANDROID_LIVE: gs("matchslot-live-test1", LIVE) } }).result, "FAIL");
  assert.equal(preflight({ profile: "production", projectsFile: projects, env: { MATCHSLOT_FIREBASE_ANDROID_LIVE: gs("matchslot-stg-test1", STG) } }).result, "FAIL");
  assert.equal(preflight({ profile: "production", projectsFile: projects, env: { MATCHSLOT_FIREBASE_ANDROID_LIVE: gs("matchslot-stg-test1", LIVE) } }).result, "FAIL");
});
test("unauthorized or non-push profiles → FAIL", () => {
  assert.equal(preflight({ profile: "development", env: {} }).result, "FAIL");
  assert.equal(preflight({ profile: "preview", env: {} }).result, "FAIL");
  assert.equal(preflight({ profile: "nonesuch", env: {} }).result, "FAIL");
});
test("eas.json drift is caught: a staging profile moved to the production environment", () => {
  const eas = JSON.parse(fs.readFileSync(path.resolve("eas.json"), "utf8"));
  eas.build.staging.environment = "production";
  const p = path.join(dir, "eas.json"); fs.writeFileSync(p, JSON.stringify(eas));
  const r = preflight({ profile: "staging", easJson: p, projectsFile: projects, env: {} });
  assert.equal(r.result, "FAIL"); assert.equal(status(r, "P1"), "FAIL");
});
test("output never contains file contents", () => {
  const p = path.join(dir, "sa.json");
  fs.writeFileSync(p, JSON.stringify({ type: "service_account", private_key: "SECRETVALUE", project_id: "x" }));
  const r = preflight({ profile: "staging", projectsFile: projects, env: { MATCHSLOT_FIREBASE_ANDROID_STAGING: p } });
  assert.equal(r.result, "FAIL");
  assert.doesNotMatch(JSON.stringify(r), /SECRETVALUE/);
});
